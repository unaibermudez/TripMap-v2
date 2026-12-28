import { test as base, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/**
 * Cada test falla si la consola ha dado algún error, aunque la página siga en
 * pie: un 404 de glyphs o de una tesela no revienta nada, pero deja el mapa sin
 * etiquetas o con huecos. Además simula la API: solo existe Islandia, el resto
 * de slugs responde 404 como el servidor.
 */
const test = base.extend<{ consoleErrors: string[]; mockApi: undefined }>({
  mockApi: [
    async ({ page }, use) => {
      await page.route('**/api/v1/public/trips/**', async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/v1/public/trips/islandia-2026') {
          await route.fulfill({ json: islandiaTripView });
        } else if (pathname === '/api/v1/public/trips/islandia-2026/geometry') {
          await route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' });
        } else {
          await route.fulfill({
            status: 404,
            contentType: 'application/problem+json',
            body: JSON.stringify({ status: 404, title: 'Not Found', detail: 'Viaje no encontrado' }),
          });
        }
      });
      await use(undefined);
    },
    { auto: true },
  ],
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        // El 404 de la API simulada para un viaje que no existe es esperado: el navegador lo registra como error.
        if (message.type() === 'error' && !message.location().url.includes('/api/v1/')) {
          errors.push(message.text());
        }
      });
      // Una excepción sin capturar no siempre sale por consola.
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      await use(errors);
      expect(errors, `errores de consola: ${errors.join(' | ')}`).toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * Un PNG de un color plano se comprime a unos pocos cientos de bytes; el mapa
 * pintado pasa de cien mil. El umbral distingue las dos cosas sin decodificar
 * la imagen, que es justo lo que hace falta para detectar el riesgo conocido
 * del slice: WebGL sin GPU deja el canvas en blanco sin dar ningún error.
 */
const CANVAS_BLANK_BYTES = 15_000;

/** Lo que tarda el `flyTo` (§3.4) más un margen para que el mapa quede quieto. */
const FLY_SETTLE_MS = 2_000;

/**
 * Sin parámetro el visor abre la portada; los tests de la parada entran por la
 * primera, como hacía antes de tener portada. La portada pide `query` vacío.
 */
async function openTrip(page: Page, query = '?stop=keflavik'): Promise<void> {
  await page.goto(`/t/islandia-2026${query}`);

  // La atribución la trae el style del satélite, que es el de partida (§2.3):
  // si está, el style se ha descargado y parseado, y las capas ya se han
  // añadido. Va contra un CDN, así que tarda bastante más que el resto de la
  // página.
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForLoadState('networkidle');
}

/**
 * Se reintenta porque las teselas siguen llegando después del `networkidle` del
 * style: con varios tests tirando a la vez de los mismos CDN, una sola medida
 * pilla el canvas a medio pintar y falla sin que haya nada roto.
 */
async function expectMapPainted(page: Page, nombre: string): Promise<void> {
  const canvas = page.locator('canvas.maplibregl-canvas');

  await expect
    .poll(async () => (await canvas.screenshot()).byteLength, {
      message: `el canvas ${nombre} parece en blanco`,
      timeout: 30_000,
    })
    .toBeGreaterThan(CANVAS_BLANK_BYTES);
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}-${name}.png` });
}

/** Ningún elemento se sale de la ventana ni deja la página con scroll lateral. */
async function expectNothingOverflows(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  if (viewport === null) return;

  // El `body` es `overflow-hidden`, así que un desbordamiento no se ve como
  // scroll de la página: hay que mirar caja por caja.
  // El contenedor que desplaza la pista del slider lleva
  // `data-testid="timeline-scroller"` (ChapterTrack.tsx).
  const scroll = await page.evaluate(() => {
    const scroller = document.querySelector('[data-testid="timeline-scroller"]');
    return {
      // La pista sí se desplaza en horizontal a propósito (§3.5); en vertical
      // no, y si lo hiciera las marcas o el nombre quedarían cortados.
      timelineOverflowY:
        scroller === null ? null : scroller.scrollHeight - scroller.clientHeight,
    };
  });
  // En la portada no hay raíl.
  if (scroll.timelineOverflowY !== null) expect(scroll.timelineOverflowY).toBe(0);

  const regions = {
    mapa: page.locator('canvas.maplibregl-canvas'),
    panel: page.getByRole('complementary', { name: 'Detalle de la parada' }),
    timeline: page.getByRole('region', { name: 'Línea de tiempo del viaje' }),
    // En móvil, con la hoja recogida, abajo van las tarjetas.
    tarjetas: page.getByRole('navigation', { name: 'Paradas del viaje' }),
    // Tiene que seguir viéndose entera: es la condición de uso del basemap
    // activo (§2.3). Que no la tape ninguna placa lo mira `expectAttributionClear`.
    atribucion: page.locator('.maplibregl-ctrl-attrib-inner'),
    // Solo en la portada, que no tiene ni panel ni raíl.
    presentacion: page.getByRole('region', { name: 'Islandia' }),
  };
  const isIntro = (await regions.presentacion.count()) > 0;
  const isMobile = viewport.width < 768;

  for (const [nombre, locator] of Object.entries(regions)) {
    const onlyOutsideIntro = nombre === 'panel' || nombre === 'timeline' || nombre === 'tarjetas';
    if (nombre === 'presentacion' ? !isIntro : isIntro && onlyOutsideIntro) continue;
    // En móvil no hay raíl, y el detalle y las tarjetas se turnan.
    if (nombre === 'timeline' && isMobile) continue;
    if ((nombre === 'panel' || nombre === 'tarjetas') && (await locator.count()) === 0) continue;
    const box = await locator.boundingBox();
    expect(box, `${nombre} no tiene caja`).not.toBeNull();
    if (box === null) continue;

    expect(box.width, `${nombre} sin ancho`).toBeGreaterThan(0);
    expect(box.height, `${nombre} sin alto`).toBeGreaterThan(0);
    expect(box.x, `${nombre} se sale por la izquierda`).toBeGreaterThanOrEqual(-1);
    expect(box.y, `${nombre} se sale por arriba`).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, `${nombre} se sale por la derecha`).toBeLessThanOrEqual(
      viewport.width + 1,
    );
    expect(box.y + box.height, `${nombre} se sale por abajo`).toBeLessThanOrEqual(
      viewport.height + 1,
    );
  }
}

type Box = { x: number; y: number; width: number; height: number };

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Las placas que flotan sobre el mapa. Las de la otra variante (escritorio o
 * móvil) no se montan o están ocultas por CSS, y no tienen caja.
 */
function overlays(page: Page) {
  return {
    // La tarjeta o, en la vista general, la ficha que la sustituye.
    tarjeta: page.getByRole('complementary', { name: 'Detalle de la parada' }),
    rail: page.getByRole('region', { name: 'Línea de tiempo del viaje' }),
    titulo: page.getByRole('heading', { level: 1 }).locator('xpath=ancestor::header[1]'),
    // La barra de escritorio y la columna de iconos de móvil.
    controles: page.getByRole('group', { name: 'Encuadre del mapa' }).locator('..'),
    tarjetas: page.getByRole('navigation', { name: 'Paradas del viaje' }),
    // Solo en la vista general y en la portada de escritorio.
    leyenda: page.getByRole('navigation', { name: 'Capítulos' }),
    // Solo en móvil: el buscador, los días y la hoja del viaje.
    buscador: page.getByRole('button', { name: /^Buscar en / }),
    dias: page.getByRole('navigation', { name: 'Días del viaje' }),
    fichaViaje: page.getByRole('region', { name: 'Islandia' }),
  };
}

const fichaViaje = (page: Page) => page.getByRole('region', { name: 'Islandia' });

/** La atribución no la tapa ninguna placa, en el estado que haya. */
async function expectAttributionClear(page: Page, estado: string): Promise<void> {
  const attribution = await page.locator('.maplibregl-ctrl-attrib').boundingBox();
  expect(attribution, `sin atribución (${estado})`).not.toBeNull();
  if (attribution === null) return;

  for (const [nombre, locator] of Object.entries(overlays(page))) {
    if (!(await locator.isVisible())) continue;
    const box = await locator.boundingBox();
    if (box === null || box.width === 0) continue;
    expect(
      intersects(attribution, box),
      `la atribución choca con ${nombre} (${estado})`,
    ).toBe(false);
  }
}

/** En escritorio la tarjeta y el raíl van uno al lado del otro, sin tocarse. */
async function expectCardBesideRail(page: Page): Promise<void> {
  const { tarjeta, rail } = overlays(page);
  const card = await tarjeta.boundingBox();
  const railBox = await rail.boundingBox();
  expect(card).not.toBeNull();
  expect(railBox).not.toBeNull();
  if (card === null || railBox === null) return;
  expect(intersects(card, railBox), 'la tarjeta y el raíl se tocan').toBe(false);
}

/** Ninguna pareja de placas se toca. Una sin caja (oculta) no cuenta. */
async function expectNoOverlaps(page: Page, estado: string): Promise<void> {
  const { tarjeta, rail, titulo, controles, leyenda } = overlays(page);
  const named = {
    titulo,
    controles,
    tarjeta,
    rail,
    atribucion: page.locator('.maplibregl-ctrl-attrib'),
  };
  const boxes: [string, Box][] = [];
  for (const [nombre, locator] of Object.entries(named)) {
    const box = await locator.boundingBox();
    expect(box, `${nombre} sin caja (${estado})`).not.toBeNull();
    if (box !== null) boxes.push([nombre, box]);
  }
  if (await leyenda.isVisible()) {
    const box = await leyenda.boundingBox();
    if (box !== null) boxes.push(['leyenda', box]);
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a === undefined || b === undefined) continue;
      expect(intersects(a[1], b[1]), `${a[0]} y ${b[0]} se tocan (${estado})`).toBe(false);
    }
  }
}

/** Una caja que tiene que existir: falla con su nombre si no la hay. */
/** Alto del header compartido sobre el visor (`SITE_HEADER_HEIGHT`). */
const HEADER = 56;

async function boxOf(locator: Locator, nombre: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${nombre} sin caja`).not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
}

/**
 * Vista general en escritorio ancho, como en el diseño: la barra y el raíl
 * llegan al margen derecho, la ficha va bajo la barra y la leyenda sobre el
 * raíl, las dos de 340 px contra el margen.
 */
async function expectOverviewLayout(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  if (viewport === null) return;
  const right = viewport.width - 24;
  const { controles, rail, leyenda } = overlays(page);

  const toolbar = await boxOf(controles, 'barra');
  expect(toolbar.y, 'la barra sube a la fila del título').toBeCloseTo(24 + HEADER, 0);
  expect(toolbar.x + toolbar.width, 'la barra va al margen derecho').toBeCloseTo(right, 0);

  const railBox = await boxOf(rail, 'raíl');
  expect(railBox.x).toBeCloseTo(24, 0);
  expect(railBox.x + railBox.width, 'el raíl llega al margen derecho').toBeCloseTo(right, 0);

  const chip = await boxOf(page.getByRole('button', { name: /^Abrir el relato de / }), 'ficha');
  expect(chip.width).toBeCloseTo(340, 0);
  expect(chip.x + chip.width).toBeCloseTo(right, 0);
  expect(chip.y, 'la ficha va 16 px bajo la barra').toBeCloseTo(84 + HEADER, 0);

  const legend = await boxOf(leyenda, 'leyenda');
  expect(legend.width).toBeCloseTo(340, 0);
  expect(legend.x + legend.width).toBeCloseTo(right, 0);
  expect(legend.y + legend.height, 'la leyenda va 20 px sobre el raíl').toBeCloseTo(
    viewport.height - 136,
    0,
  );
}

/** El cambio de basemap: conmutador en escritorio, botón de icono en móvil. */
async function chooseBasemap(page: Page, desktop: boolean, label: 'Mapa' | 'Satélite') {
  if (desktop) {
    await page.getByRole('group', { name: 'Tipo de mapa' }).getByRole('button', { name: label }).click();
  } else {
    await page.getByRole('button', { name: `Cambiar a ${label.toLowerCase()}` }).click();
  }
}

/** Arrastra con el ratón el asa de la hoja de móvil `dy` px en vertical. */
async function dragGrabber(page: Page, dy: number): Promise<void> {
  const box = await page.getByRole('button', { name: /^(Ampliar|Reducir) el relato$/ }).boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy / 2, { steps: 4 });
  await page.mouse.move(x, y + dy, { steps: 4 });
  await page.mouse.up();
}

const carouselOf = (page: Page) => page.getByRole('navigation', { name: 'Paradas del viaje' });

/** En móvil, abre la hoja tocando la tarjeta activa. */
async function openSheet(page: Page): Promise<void> {
  await carouselOf(page).getByRole('button', { name: /^Abrir el relato de / }).click();
  await expect(page.locator('#stop-panel-content')).toBeVisible();
}

const sheetHeightOf = async (page: Page): Promise<number> =>
  (await boxOf(page.getByRole('complementary', { name: 'Detalle de la parada' }), 'hoja')).height;

test.describe('layout del viaje', () => {
  test('en escritorio la pista del capítulo abierto cabe sin desplazarse', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'en móvil la pista se desplaza a propósito');

    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await openTrip(page);
      const overflowX = await page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="timeline-scroller"]');
        return scroller === null ? null : scroller.scrollWidth - scroller.clientWidth;
      });
      expect(overflowX, `ancho ${width}`).toBe(0);
    }
  });

  test('el mapa se pinta y nada se desborda', async ({ page }, testInfo) => {
    await openTrip(page);

    await expectMapPainted(page, 'del mapa');

    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'inicial');
    if (testInfo.project.name === 'escritorio') await expectCardBesideRail(page);
    // Solo la tarjeta, la hoja o el carrusel navegan a la siguiente parada.
    await expect(page.getByRole('button', { name: /Siguiente/ })).toHaveCount(1);
    // En la primera parada no hay anterior: la acción secundaria vuelve a la portada.
    await expect(page.getByRole('button', { name: /Anterior/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Volver a la portada' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Siguiente/ })).toHaveAccessibleName(
      'Siguiente parada: Camping de Hveragerði',
    );
    await shoot(page, testInfo, '01-inicial');
  });

  test('las tres familias de letra están cargadas', async ({ page, isMobile }) => {
    // En móvil el título a la vista, en serif, es el de la portada.
    await openTrip(page, isMobile ? '' : undefined);
    // En móvil nada va en mono y el navegador no la pide solo:
    // se pide aquí, que comprueba igual que se sirve.
    if (isMobile) await page.evaluate(() => document.fonts.load('400 16px "IBM Plex Mono"'));
    await page.evaluate(() => document.fonts.ready);

    // Los nombres son los que registra el Fonts API de Astro (astro.config.mjs).
    const loaded = await page.evaluate(() => ({
      newsreader: document.fonts.check('500 16px Newsreader'),
      schibsted: document.fonts.check('400 16px "Schibsted Grotesk"'),
      plex: document.fonts.check('400 16px "IBM Plex Mono"'),
      families: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
    }));
    expect(loaded.newsreader, loaded.families.join(', ')).toBe(true);
    expect(loaded.schibsted, loaded.families.join(', ')).toBe(true);
    expect(loaded.plex, loaded.families.join(', ')).toBe(true);

    // Newsreader viene con su eje de tamaño óptico (`opsz`, como el diseño):
    // con él, el mismo texto mide distinto a 6 que a 72.
    const widths = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.textContent = 'Caminando entre dos continentes';
      probe.style.cssText = 'position:absolute;white-space:nowrap;font:500 32px Newsreader';
      // El nombre que registra Astro lleva un sufijo: se toma el del título.
      const title = document.querySelector('h1');
      if (title !== null) probe.style.fontFamily = getComputedStyle(title).fontFamily;
      document.body.append(probe);
      const width = (opsz: number) => {
        probe.style.fontVariationSettings = `'opsz' ${opsz}`;
        return probe.getBoundingClientRect().width;
      };
      const result = { small: width(6), large: width(72) };
      probe.remove();
      return result;
    });
    expect(widths.small - widths.large, 'Newsreader sin eje opsz').toBeGreaterThan(20);
  });

  test('la timeline muestra el capítulo activo y navega', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'en móvil no hay raíl');
    await openTrip(page);

    const timeline = page.getByRole('region', { name: 'Línea de tiempo del viaje' });
    const slider = timeline.getByRole('slider', { name: 'Parada actual' });

    // Las marcas son decorado: el único control de la pista es el slider (§3.5).
    await expect(slider.getByRole('button')).toHaveCount(0);

    // El slider dice qué parada es; en escritorio, además, se lee su nombre
    // bajo la pista. En móvil la pista solo lleva puntos.
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Aeropuerto de Keflavík');
    await expect(timeline.getByText('Aeropuerto de Keflavík')).toBeVisible();

    // Cruzar al segundo capítulo: se expande solo, sin estado aparte (§3.5).
    await page.getByRole('button', { name: /Siguiente/ }).click({ clickCount: 6 });
    await expect(slider).toHaveAttribute('aria-valuenow', '6');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Seljalandsfoss');
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(timeline.getByText('Seljalandsfoss')).toBeVisible();
    await expect(slider.getByRole('button')).toHaveCount(0);
    await expect(timeline.getByRole('button', { name: 'Ir al capítulo Círculo Dorado' })).toBeVisible();

    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectNothingOverflows(page);
    await shoot(page, testInfo, '02-segundo-capitulo');

    // Recorte del raíl solo: es donde se ve si los días y el nombre se leen y
    // si las marcas se distinguen entre recorridas, actual y pendientes.
    await timeline.screenshot({ path: `e2e/screenshots/${testInfo.project.name}-04-timeline.png` });
  });
});

test.describe('tarjeta de la parada', () => {
  test('foto, datos, relato y fotos que cambian sin tocar la URL', async ({ page }, testInfo) => {
    await openTrip(page, '?stop=thingvellir');
    const desktop = testInfo.project.name === 'escritorio';
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    // La foto lleva `alt=""`: la describe su pie, que da nombre a la figura.
    const hero = panel.getByRole('figure', { name: 'Camino al parque, con la montaña nevada de frente' });

    // En móvil la foto y los datos van en la hoja.
    if (!desktop) {
      await expect(hero).toBeHidden();
      await openSheet(page);
    }

    await expect(hero).toBeVisible();
    await expect(hero.getByRole('img')).toHaveCount(0);
    await expect(hero.getByText('1 / 6', { exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Ver las fotos a pantalla completa' })).toBeVisible();
    await expect(
      panel.getByRole('heading', { level: 2, name: 'Caminando entre dos continentes' }),
    ).toBeVisible();
    if (desktop) {
      await expect(panel.getByText('64,27° N · 21,12° O')).toBeVisible();
      await expect(panel.getByText('Llegada en coche', { exact: true })).toBeVisible();
    } else {
      await expect(panel.getByText('Þingvellir', { exact: true })).toBeVisible();
      await expect(panel.getByText('Día 2 · parada 4 de 30', { exact: true })).toBeVisible();
      await expect(panel.getByText(/^([\d.,]+ km en coche|En coche)$/)).toBeVisible();
    }
    await expect(panel.getByRole('button', { name: /Anterior/ })).toHaveAccessibleName(
      'Anterior: Cráter Kerið',
    );
    await expect(panel.getByRole('button', { name: /Siguiente/ })).toContainText('Gullfoss');

    const thumbs = panel.getByRole('button', { name: /^Ver foto \d+/ });
    if (!desktop) {
      // El diseño de móvil no lleva miniaturas: las fotos se pasan en la galería.
      await expect(thumbs).toHaveCount(0);
      await shoot(page, testInfo, '08-tarjeta');
      return;
    }

    await expect(thumbs).toHaveCount(6);
    const first = panel.getByRole('button', {
      name: 'Ver foto 1: Camino al parque, con la montaña nevada de frente',
    });
    const second = panel.getByRole('button', { name: /^Ver foto 2: La cascada de Öxarárfoss/ });
    await expect(first).toHaveAttribute('aria-current', 'true');
    await expect(second).not.toHaveAttribute('aria-current');

    const url = page.url();
    const historyLength = await page.evaluate(() => window.history.length);
    await second.click();
    await expect(second).toHaveAttribute('aria-current', 'true');
    await expect(first).not.toHaveAttribute('aria-current');
    await expect(
      panel.getByRole('figure', { name: 'La cascada de Öxarárfoss contra la pared de basalto' }),
    ).toBeVisible();
    await expect(panel.getByRole('figure').getByText('2 / 6', { exact: true })).toBeVisible();
    // Cambiar de foto no es navegar: ni URL ni historial.
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength);

    // Cambiar de parada vuelve a la primera foto. Las miniaturas se
    // reutilizan: la que tenía el foco lo conserva.
    await first.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    const gullfoss = panel.getByRole('button', { name: /^Ver foto 1: / });
    await expect(gullfoss).toHaveAttribute('aria-current', 'true');
    await expect(gullfoss).toBeFocused();
    await expect(thumbs).toHaveCount(2);
    await shoot(page, testInfo, '08-tarjeta');
  });

  test('cada parada se lee desde arriba', async ({ page }, testInfo) => {
    await openTrip(page, '?stop=thingvellir');
    const mobile = testInfo.project.name !== 'escritorio';
    if (mobile) await openSheet(page);
    // En móvil se desplaza el relato entero; en escritorio, bajo la foto.
    const scroller = mobile ? page.locator('#stop-panel-content') : page.locator('#stop-panel-content > div').last();
    await expect(scroller).toHaveCSS('overflow-y', 'auto');

    await scroller.evaluate((element) => element.scrollTo(0, 240));
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);

    await page.getByRole('button', { name: /Siguiente/ }).click();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(page.getByRole('heading', { level: 2, name: 'La cascada gigante' }).last()).toBeVisible();
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test('atrás vuelve a la parada anterior sin volver a pedir el viaje', async ({ page, isMobile }) => {
    await openTrip(page, '?stop=thingvellir');
    if (isMobile) await openSheet(page);
    let tripRequests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/public/trips/')) tripRequests += 1;
    });

    const next = page.getByRole('button', { name: /Siguiente/ });
    await next.click();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await next.click();
    await expect(page).not.toHaveURL(/\?stop=gullfoss$/);

    await page.goBack();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(page.getByRole('heading', { level: 2, name: 'La cascada gigante' }).last()).toBeVisible();
    expect(tripRequests).toBe(0);
  });

  test('en la última parada el botón principal pasa a «Ver el viaje entero» sin perder el foco', async ({
    page,
    isMobile,
  }) => {
    // La última parada (la vuelta al aeropuerto) no tiene fotos: la tarjeta
    // también tiene que verse bien sin ellas.
    await openTrip(page, '?stop=blue-lagoon');
    if (isMobile) await openSheet(page);
    const next = page.getByRole('button', { name: /Siguiente/ });
    await next.click();
    await expect(page).toHaveURL(/\?stop=keflavik-regreso$/);
    await expect(next).toHaveCount(0);
    const whole = page.getByRole('button', { name: 'Ver el viaje entero' });
    await expect(whole).toBeFocused();
    // Es el mismo botón: Enter lleva a la vista general.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Vista general' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // El cierre va al final del relato (en móvil, con la hoja abierta).
    if (isMobile) {
      await page.getByRole('button', { name: /^Seguir en / }).click();
      await openSheet(page);
    } else {
      await page.getByRole('button', { name: /Abrir el relato de Aeropuerto de Keflavík/ }).click();
    }
    await expect(page.getByRole('region', { name: 'Fin del viaje' })).toContainText(
      '30 paradas en 11 días',
    );
  });
});

test.describe('galería a pantalla completa', () => {
  test('se abre desde la foto, pasa fotos sin tocar la URL y Esc la cierra', async ({
    page,
  }, testInfo) => {
    const desktop = testInfo.project.name === 'escritorio';
    // Al tamaño del diseño (Galeria), para la captura de referencia.
    await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    await openTrip(page, '?stop=thingvellir');
    await expectMapPainted(page, 'bajo la galería');

    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    // En móvil la foto va en la hoja.
    if (!desktop) await openSheet(page);
    const fullscreen = panel.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
    const gallery = page.getByRole('dialog', { name: 'Fotos de Þingvellir' });
    const counter = (n: number) => gallery.getByText(`Foto ${n} de 6`, { exact: true });
    const thumbs = gallery.getByRole('button', { name: /^Foto \d+/ });
    const previous = gallery.getByRole('button', { name: 'Foto anterior' });
    const next = gallery.getByRole('button', { name: 'Foto siguiente' });

    await expect(gallery).toBeHidden();
    const url = page.url();
    const historyLength = await page.evaluate(() => window.history.length);

    const tripTitle = page.getByText('Islandia', { exact: true });
    // Los del mapa grande: en escritorio la galería trae su minimapa.
    const attribution = page.locator('.maplibregl-ctrl-attrib:not(dialog *)');
    await expect(tripTitle).toBeVisible();

    await fullscreen.click();
    await expect(gallery).toBeVisible();
    // Detrás del velo solo queda el mapa, como en el diseño: sin placas. Su
    // atribución la lleva el minimapa (escritorio) o no hace falta (móvil:
    // velo opaco).
    await expect(page.locator('canvas.maplibregl-canvas:not(dialog *)')).toBeVisible();
    await expect(tripTitle).toBeHidden();
    await expect(attribution).toBeHidden();
    await expect(gallery.getByRole('heading', { level: 1, name: 'Þingvellir' })).toBeVisible();
    await expect(gallery.getByText('Círculo Dorado', { exact: true })).toBeVisible();
    await expect(counter(1)).toBeVisible();
    // El contador se anuncia al pasar de foto.
    await expect(counter(1)).toHaveAttribute('aria-live', 'polite');
    // La foto lleva `alt=""`: la describe el pie, con su fecha.
    await expect(
      gallery.getByRole('figure', { name: 'Camino al parque, con la montaña nevada de frente 30 abr 2026' }),
    ).toBeVisible();
    // Al abrirse, el foco entra en el diálogo por su primer control.
    await expect(gallery.getByRole('button', { name: 'Volver al mapa' })).toBeFocused();
    await expect(thumbs).toHaveCount(6);
    await expect(thumbs.first()).toHaveAttribute('aria-current', 'true');

    // Con la galería abierta las flechas pasan fotos, no paradas.
    await page.keyboard.press('ArrowRight');
    await expect(counter(2)).toBeVisible();
    await expect(thumbs.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(thumbs.first()).not.toHaveAttribute('aria-current');

    // Las flechas laterales son solo de escritorio; en móvil, las miniaturas.
    if (desktop) {
      await next.click();
    } else {
      await expect(previous).toBeHidden();
      await expect(next).toBeHidden();
      await thumbs.nth(2).click();
    }
    await expect(counter(3)).toBeVisible();
    await expect(thumbs.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(
      gallery.getByRole('figure', { name: /^La falla entre placas, con el lago y las montañas detrás/ }),
    ).toBeVisible();
    // Nada se sale de la ventana; la tira de miniaturas se desplaza por dentro.
    const photoFigure = gallery.locator('figure').first();
    const minimap = gallery.getByRole('figure', { name: 'Þingvellir 64,27° N · 21,12° O' });
    for (const [nombre, locator] of Object.entries({
      cabecera: gallery.locator('header'),
      foto: photoFigure.locator('img'),
      pie: photoFigure.locator('figcaption'),
      miniaturas: thumbs.first().locator('..'),
      ...(desktop ? { minimapa: minimap } : {}),
    })) {
      const box = await boxOf(locator, nombre);
      expect(box.x, `${nombre} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
      expect(box.y, `${nombre} se sale por arriba`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${nombre} se sale por la derecha`).toBeLessThanOrEqual(
        (page.viewportSize()?.width ?? 0) + 1,
      );
      expect(box.y + box.height, `${nombre} se sale por abajo`).toBeLessThanOrEqual(
        (page.viewportSize()?.height ?? 0) + 1,
      );
    }
    // El minimapa, abajo a la derecha, no pisa ni el pie ni las miniaturas.
    if (desktop) {
      const map = await boxOf(minimap, 'minimapa');
      for (const [nombre, locator] of Object.entries({
        pie: photoFigure.locator('figcaption'),
        miniaturas: thumbs.first().locator('..'),
      })) {
        expect(intersects(map, await boxOf(locator, nombre)), `el minimapa pisa ${nombre}`).toBe(false);
      }
    }
    // Sin el ratón encima de «Foto siguiente», que saldría con su fondo de hover.
    await page.mouse.move(0, 0);
    if (desktop) {
      // El minimapa es otro MapLibre: se espera a que pinte sus teselas.
      const minimapCanvas = gallery.getByRole('region', { name: 'Ubicación de Þingvellir en el mapa' });
      await expect
        .poll(async () => (await minimapCanvas.screenshot()).byteLength, {
          message: 'el minimapa parece en blanco',
          timeout: 30_000,
        })
        .toBeGreaterThan(CANVAS_BLANK_BYTES / 4);
      await page.waitForLoadState('networkidle');
    }
    await shoot(page, testInfo, 'ref-galeria');

    // Sin dar la vuelta en los extremos.
    await thumbs.first().click();
    await page.keyboard.press('ArrowLeft');
    await expect(counter(1)).toBeVisible();
    await thumbs.last().click();
    await page.keyboard.press('ArrowRight');
    await expect(counter(6)).toBeVisible();
    if (desktop) {
      await expect(next).toHaveAttribute('aria-disabled', 'true');
      // Desactivado con `aria-disabled`: Playwright no lo pulsa sin `force`.
      await next.click({ force: true });
      await expect(counter(6)).toBeVisible();
      await previous.click();
      await expect(counter(5)).toBeVisible();
      await expect(next).not.toHaveAttribute('aria-disabled');
      await thumbs.first().click();
      await expect(previous).toHaveAttribute('aria-disabled', 'true');
    }
    await thumbs.nth(2).click();
    await expect(counter(3)).toBeVisible();

    // Pasar fotos no es navegar: ni URL ni historial.
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength);

    // Esc tiene un solo camino: el listener de App cierra la galería en el
    // store y cancela la tecla, así que el navegador no pide cerrar el diálogo
    // (`cancel`) y este se cierra una sola vez, desde el store.
    const dialog = page.locator('dialog');
    await dialog.evaluate((element) => {
      for (const type of ['cancel', 'close']) {
        element.addEventListener(type, () => {
          element.dataset.events = `${element.dataset.events ?? ''}${type};`;
        });
      }
    });
    await page.keyboard.press('Escape');
    await expect(gallery).toBeHidden();
    await expect(dialog).toHaveAttribute('data-events', 'close;');
    // El diálogo devuelve el foco al botón que lo abrió, y las placas vuelven.
    await expect(fullscreen).toBeFocused();
    await expect(tripTitle).toBeVisible();
    await expect(attribution).toBeVisible();
    // La tarjeta se queda en la foto que se estaba viendo.
    await expect(
      panel.getByRole('figure', { name: 'La falla entre placas, con el lago y las montañas detrás' }),
    ).toBeVisible();
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength);

    // Cerrada, las flechas vuelven a mover de parada.
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
  });

  test('el minimapa se crea al abrir y se quita al cerrar, solo en escritorio', async ({
    page,
  }, testInfo) => {
    const desktop = testInfo.project.name === 'escritorio';
    await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    await openTrip(page, '?stop=thingvellir');
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    if (!desktop) await openSheet(page);
    const fullscreen = panel.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
    const gallery = page.getByRole('dialog', { name: 'Fotos de Þingvellir' });
    const minimap = gallery.getByRole('region', { name: 'Ubicación de Þingvellir en el mapa' });
    const canvases = () => page.evaluate(() => document.querySelectorAll('canvas').length);

    expect(await canvases()).toBe(1);
    // Cada cierre tiene que soltar su contexto WebGL: si no, se acumulan.
    for (let i = 0; i < 5; i++) {
      await fullscreen.click();
      await expect(gallery).toBeVisible();
      if (desktop) {
        await expect(minimap).toBeVisible();
        // La atribución del basemap también en el minimapa (§2.3).
        await expect(gallery.locator('.maplibregl-ctrl-attrib')).toBeVisible();
        await expect(gallery.getByRole('link', { name: /Esri/i }).first()).toBeVisible({
          timeout: 30_000,
        });
        expect(await canvases()).toBe(2);
      } else {
        // En móvil no hay minimapa, ni siquiera oculto.
        await expect(minimap).toHaveCount(0);
        expect(await canvases()).toBe(1);
      }
      await page.keyboard.press('Escape');
      await expect(gallery).toBeHidden();
      expect(await canvases()).toBe(1);
    }

    // Con Positron, el minimapa lleva su fondo y su atribución, la de OSM y CARTO.
    if (desktop) {
      await chooseBasemap(page, desktop, 'Mapa');
      await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
      await fullscreen.click();
      await expect(minimap).toBeVisible();
      await expect(gallery.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
      await expect(gallery.getByRole('link', { name: /OpenStreetMap/i })).toBeVisible();
      await expect(gallery.getByRole('link', { name: /Esri/i })).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      await page.keyboard.press('Escape');
      await expect(gallery).toBeHidden();
      expect(await canvases()).toBe(1);
    }
  });

  test('en móvil la miniatura activa se ve siempre, y apaisado sigue siendo móvil', async ({
    page,
  }) => {
    test.skip(test.info().project.name !== 'movil', 'la tira solo se desplaza en móvil');
    await page.setViewportSize({ width: 390, height: 844 });
    await openTrip(page, '?stop=thingvellir');
    await openSheet(page);
    const fullscreen = page
      .getByRole('complementary', { name: 'Detalle de la parada' })
      .getByRole('button', { name: 'Ver las fotos a pantalla completa' });
    const gallery = page.getByRole('dialog', { name: 'Fotos de Þingvellir' });
    const last = gallery.getByRole('button', { name: /^Foto 6: / });

    // Seis miniaturas no caben en 390 px: la sexta empieza fuera de la tira.
    await fullscreen.click();
    await expect(last).not.toBeInViewport();

    // Con las flechas, la tira sigue a la foto.
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await expect(gallery.getByText('Foto 6 de 6', { exact: true })).toBeVisible();
    await expect(last).toHaveAttribute('aria-current', 'true');
    await expect(last).toBeInViewport({ ratio: 1 });

    // Al volver a abrir, la tira es nueva y empieza en la activa.
    await page.keyboard.press('Escape');
    await expect(gallery).toBeHidden();
    await fullscreen.click();
    await expect(last).toBeInViewport({ ratio: 1 });

    // Un móvil apaisado no tiene alto para la disposición de escritorio: sigue
    // la de móvil, sin flechas laterales y con la foto a todo el ancho.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(gallery.getByRole('button', { name: 'Foto siguiente' })).toBeHidden();
    const photo = await boxOf(gallery.locator('figure img'), 'foto apaisada');
    expect(photo.height, 'la foto apaisada no se queda en una miniatura').toBeGreaterThan(150);
    const caption = await boxOf(gallery.locator('figcaption'), 'pie apaisado');
    expect(caption.y + caption.height, 'el pie cabe').toBeLessThanOrEqual(390);
    await expect(last).toBeInViewport({ ratio: 1 });
  });
});

test.describe('escritorio estrecho', () => {
  test.skip(({ isMobile }) => isMobile === true, 'solo aplica a escritorio');

  test('la barra baja bajo el título y nada se pisa', async ({ page }, testInfo) => {
    for (const size of [
      { width: 1024, height: 768 },
      { width: 800, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await openTrip(page);
      const estado = `${size.width}×${size.height}`;
      await expectNoOverlaps(page, estado);
      await expectNothingOverflows(page);

      // La placa del título mide lo que dice `TITLE_PLATE_HEIGHT` (layout.ts).
      const title = await overlays(page).titulo.boundingBox();
      expect(title?.height ?? 0, `alto del título (${estado})`).toBeCloseTo(70, 0);

      await page.getByRole('button', { name: 'Vista general' }).click();
      await page.waitForTimeout(FLY_SETTLE_MS);
      await expectNoOverlaps(page, `${estado}, vista general`);
      if (size.width !== 1440) await shoot(page, testInfo, `07-estrecho-${size.width}`);
    }
  });
});

test.describe('tipo de mapa', () => {
  test('empieza en satélite, cambia a Positron y vuelve, sin perder las capas del viaje', async ({
    page,
  }, testInfo) => {
    // Volver a poner sources y capas sobre el style nuevo es lo que puede
    // fallar aquí (§3.8), y falla como excepción al filtrar una capa que ya no
    // existe.
    await openTrip(page);
    const desktop = testInfo.project.name === 'escritorio';
    const selector = page.getByRole('group', { name: 'Tipo de mapa' });

    // El satélite es el basemap de partida (§2.3). En móvil el botón ofrece el
    // otro.
    if (desktop) {
      await expect(selector.getByRole('button', { name: 'Satélite' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    } else {
      await expect(page.getByRole('button', { name: 'Cambiar a mapa' })).toBeVisible();
    }

    await chooseBasemap(page, desktop, 'Mapa');

    // La atribución de OSM/CARTO es la señal de que el style de Positron ha
    // cargado, igual que la de Esri lo es para el satélite.
    await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: /OpenStreetMap/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Esri/i })).toHaveCount(0);
    if (desktop) {
      await expect(selector.getByRole('button', { name: 'Mapa' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    } else {
      await expect(page.getByRole('button', { name: 'Cambiar a satélite' })).toBeVisible();
    }
    await page.waitForLoadState('networkidle');

    await expectMapPainted(page, 'de Positron');

    // Navegar después del cambio toca el filtro de la parada activa y la source
    // de la ruta recorrida: si no se hubieran vuelto a añadir, reventaría aquí.
    // En móvil, con las tarjetas, «Siguiente» es de teclado.
    if (desktop) await page.getByRole('button', { name: /Siguiente/ }).click();
    else await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=hveragerdi$/);
    await page.waitForTimeout(FLY_SETTLE_MS);

    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'Positron');
    await shoot(page, testInfo, '05-positron');

    await chooseBasemap(page, desktop, 'Satélite');
    await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({
      timeout: 30_000,
    });

    if (desktop) await page.getByRole('button', { name: /Siguiente/ }).click();
    else await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=kerid$/);
  });
});

test.describe('tarjetas en móvil', () => {
  test.skip(({ isMobile }) => isMobile !== true, 'solo aplica a la variante de móvil');

  const scrollToCard = (page: Page, index: number) =>
    page.getByTestId('stop-carousel').evaluate((scroller, target) => {
      const card = scroller.children[target] as HTMLElement;
      scroller.scrollTo({ left: card.offsetLeft - (scroller.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
    }, index);
  const historyLength = (page: Page) => page.evaluate(() => window.history.length);

  test('deslizar cambia de parada y deja una sola entrada en el historial', async ({ page }, testInfo) => {
    await openTrip(page, '?stop=thingvellir');
    const active = carouselOf(page).getByRole('button', { name: /^Abrir el relato de / });
    await expect(active).toHaveAccessibleName('Abrir el relato de Þingvellir');
    await expect(active).toContainText('Día 2 · 4 de 30');
    await expect(active).toContainText('Caminando entre dos continentes');
    await expect(active).toBeInViewport({ ratio: 1 });
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'tarjetas');
    await shoot(page, testInfo, '03-tarjetas');

    const before = await historyLength(page);
    // Tres tarjetas de golpe, como un deslizamiento largo.
    await scrollToCard(page, 6);
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(active).toHaveAccessibleName('Abrir el relato de Seljalandsfoss');
    expect(await historyLength(page)).toBe(before + 1);

    await page.goBack();
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
    await expect(active).toHaveAccessibleName('Abrir el relato de Þingvellir');
    await expect(active).toBeInViewport({ ratio: 1 });
  });

  test('tocar otra tarjeta va a ella y tocar la activa abre la hoja', async ({ page }) => {
    await openTrip(page, '?stop=thingvellir');
    // La siguiente asoma por la derecha.
    await carouselOf(page).getByRole('button', { name: 'Ir a Gullfoss' }).click({ position: { x: 4, y: 60 } });
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(page.locator('#stop-panel-content')).toHaveCount(0);

    await openSheet(page);
    await expect(carouselOf(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar el relato' }).click();
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Gullfoss' })).toBeFocused();
  });

  test('si la parada cambia por otra vía, el carrusel se coloca sin añadir historial de más', async ({ page }) => {
    await openTrip(page, '?stop=keflavik');
    const before = await historyLength(page);
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Seljalandsfoss' })).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    expect(await historyLength(page)).toBe(before + 6);
  });

  test('anterior y siguiente se alcanzan con el teclado, sin deslizar', async ({ page }) => {
    await openTrip(page, '?stop=thingvellir');
    const carousel = carouselOf(page);
    const next = carousel.getByRole('button', { name: 'Siguiente parada: Gullfoss' });
    await next.focus();
    expect((await boxOf(next, 'siguiente')).height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await carousel.getByRole('button', { name: 'Anterior: Þingvellir' }).press('Enter');
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
    // Solo la tarjeta activa entra en el tabulador.
    await expect(carousel.locator('[data-testid="stop-carousel"] button[tabindex="0"]')).toHaveCount(1);
  });

  test('solo se cargan las fotos cercanas a la parada activa', async ({ page }) => {
    await openTrip(page, '?stop=keflavik');
    const images = page.getByTestId('stop-carousel').locator('img');
    await expect(page.getByTestId('stop-carousel').locator('button')).toHaveCount(30);
    expect(await images.count()).toBeLessThanOrEqual(3);
  });
});

test.describe('hoja inferior en móvil', () => {
  test.skip(({ isMobile }) => isMobile !== true, 'solo aplica a la variante de móvil');

  test('media altura y completa, con la atribución a la vista, y se cierra', async ({ page }, testInfo) => {
    await openTrip(page);
    await openSheet(page);
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await expect(panel.getByRole('heading', { level: 2, name: 'Aterrizamos y recogemos el coche' })).toBeFocused();
    await expect(panel.getByRole('figure', { name: /Jeep con tienda de techo/i })).toBeVisible();
    const grabber = page.getByRole('button', { name: 'Ampliar el relato' });
    await expect(grabber).toHaveAttribute('aria-expanded', 'false');
    await expect(grabber).toHaveAttribute('aria-controls', 'stop-panel-content');
    const half = await sheetHeightOf(page);
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'hoja a media altura');
    await shoot(page, testInfo, '03-hoja-media');

    await grabber.click();
    await expect(page.getByRole('button', { name: 'Reducir el relato' })).toHaveAttribute('aria-expanded', 'true');
    expect(await sheetHeightOf(page)).toBeGreaterThan(half + 100);
    await expectAttributionClear(page, 'hoja completa');
    await shoot(page, testInfo, '03-hoja-completa');

    await page.getByRole('button', { name: 'Cerrar el relato' }).click();
    await expect(panel).toHaveCount(0);
    await expect(carouselOf(page)).toBeVisible();
  });

  test('se amplía, se reduce y se recoge arrastrando', async ({ page }) => {
    await openTrip(page);
    await openSheet(page);
    const half = await sheetHeightOf(page);

    // Un arrastre corto no la cambia de sitio.
    await dragGrabber(page, -40);
    await expect.poll(() => sheetHeightOf(page)).toBeCloseTo(half, 0);
    await dragGrabber(page, -220);
    await expect(page.getByRole('button', { name: 'Reducir el relato' })).toBeVisible();
    await dragGrabber(page, 220);
    await expect(page.getByRole('button', { name: 'Ampliar el relato' })).toBeVisible();
    await dragGrabber(page, 300);
    await expect(page.locator('#stop-panel-content')).toHaveCount(0);
    await expect(carouselOf(page)).toBeVisible();
  });

  test('tras arrastrar con el dedo, el toque y el teclado siguen valiendo', async ({ page }) => {
    await openTrip(page);
    await openSheet(page);
    const box = await page.getByRole('button', { name: 'Ampliar el relato' }).boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;

    // Un arrastre táctil de verdad: con el dedo no llega `click` al soltar.
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }],
      });
    await touch('touchStart', 0);
    for (const dy of [-20, -80, -160, -220]) await touch('touchMove', dy);
    // El dedo se para antes de soltar. Soltando en marcha Chrome lanza una
    // inercia, y el toque que llega mientras dura solo la frena: no da `click`.
    await page.waitForTimeout(150);
    await touch('touchMove', -220);
    await touch('touchEnd', -220);
    const shrink = page.getByRole('button', { name: 'Reducir el relato' });
    await expect(shrink).toBeVisible();

    await shrink.tap();
    await expect(page.getByRole('button', { name: 'Ampliar el relato' })).toBeVisible();

    await page.getByRole('button', { name: 'Ampliar el relato' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Reducir el relato' })).toBeVisible();
  });

  test('en la vista general, una parada de cualquier capítulo lleva a ella y vuelven las tarjetas', async ({ page }, testInfo) => {
    await openTrip(page);
    await page.getByRole('button', { name: 'Vista general' }).click();
    const sheet = fichaViaje(page);
    await expect(sheet).toBeVisible();
    await expect(carouselOf(page)).toHaveCount(0);
    await shoot(page, testInfo, '06-vista-general-viaje');
    await sheet.getByRole('button', { name: /^Seljalandsfoss/ }).click();
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Seljalandsfoss' })).toBeFocused();
  });
});

test.describe('portada', () => {
  test('presenta el viaje y «Empezar el viaje» lleva a la primera parada; atrás vuelve', async ({
    page,
  }, testInfo) => {
    await openTrip(page, '');
    const desktop = testInfo.project.name === 'escritorio';
    const empezar = page.getByRole('button', { name: 'Empezar el viaje' });
    const { leyenda, rail } = overlays(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Islandia' })).toBeVisible();
    await expect(page.getByText('once días')).toBeVisible();
    if (!desktop) await expect(fichaViaje(page)).toContainText('11 días · 30 paradas · en coche');
    await expect(empezar).toBeVisible();
    await expect(rail).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Detalle de la parada' })).toHaveCount(0);
    if (desktop) {
      await expect(leyenda).toBeVisible();
      await expect(leyenda.getByRole('button')).toHaveCount(6);
    }
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'portada');
    await shoot(page, testInfo, '00-portada');

    await empezar.click();
    await expect(page).toHaveURL(/\?stop=keflavik$/);
    await expect(desktop ? rail : carouselOf(page)).toBeVisible();
    await expect(empezar).toHaveCount(0);

    await page.goBack();
    await expect(empezar).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });

  test('en escritorio, → empieza el viaje y un capítulo de la leyenda lleva a su primera parada', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'la leyenda y el teclado son de escritorio');
    await openTrip(page, '');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=keflavik$/);

    await page.goBack();
    await overlays(page).leyenda.getByRole('button', { name: 'Ir al capítulo Costa Sur' }).click();
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
  });
});

test.describe('pistas al pasar el ratón', () => {
  test('el raíl dice el nombre de la parada que hay bajo el ratón', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'el ratón es de escritorio');
    await openTrip(page);
    const slider = page.getByRole('slider');
    const box = await slider.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;

    // Seis paradas en el primer capítulo: la última ocupa la sexta franja.
    await page.mouse.move(box.x + box.width * (5.5 / 6), box.y + box.height / 2);
    await expect(slider.getByText('Camping de Úthlíð')).toBeVisible();
    await page.mouse.move(box.x + box.width / 2, box.y - 60);
    await expect(slider.getByText('Aeropuerto de Keflavík')).toBeVisible();
  });
});

test.describe('vista general', () => {
  test('«Vista general» cambia la tarjeta por la ficha y la leyenda, y se sale de ella', async ({
    page,
  }, testInfo) => {
    await openTrip(page);
    const desktop = testInfo.project.name === 'escritorio';
    const todo = page.getByRole('button', { name: 'Vista general' });
    const parada = page.getByRole('button', { name: 'Centrar en la parada actual' });
    const ficha = page.getByRole('button', { name: 'Abrir el relato de Aeropuerto de Keflavík' });
    const { leyenda } = overlays(page);
    const siguiente = page.getByRole('button', { name: /Siguiente/ });

    await expect(todo).toHaveAttribute('aria-pressed', 'false');
    await expect(parada).toHaveAttribute('aria-pressed', 'true');
    // En móvil la tarjeta activa tiene el mismo nombre que la ficha, que no está.
    if (desktop) await expect(ficha).toBeHidden();
    await expect(leyenda).toBeHidden();

    await todo.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'true');
    await expect(parada).toHaveAttribute('aria-pressed', 'false');
    if (desktop) await expect(ficha).toBeVisible();
    await expect(page.locator('#stop-panel-content')).toBeHidden();
    if (desktop) {
      // La ficha sustituye a la tarjeta entera, navegación incluida.
      await expect(leyenda).toBeVisible();
      await expect(leyenda.getByRole('listitem')).toHaveCount(6);
      await expect(leyenda).toContainText('Círculo Dorado');
      await expect(leyenda).toContainText('29 abr – 1 may · 6');
      await expect(leyenda).toContainText('1–2 may · 7');
      await expect(siguiente).toHaveCount(0);
      await expectOverviewLayout(page);
    } else {
      // En móvil abajo va la hoja del viaje, con los capítulos en la lista, sin navegación.
      await expect(leyenda).toHaveCount(0);
      await expect(fichaViaje(page)).toContainText('Círculo Dorado');
      await expect(fichaViaje(page)).toContainText('Costa Sur');
      await expect(fichaViaje(page).getByRole('button', { name: 'Seguir en Aeropuerto de Keflavík' })).toBeVisible();
      await expect(siguiente).toHaveCount(0);
    }
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'vista general');

    await chooseBasemap(page, desktop, 'Mapa');
    await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await expectMapPainted(page, 'de la vista general');
    await expectAttributionClear(page, 'vista general en Positron');
    await shoot(page, testInfo, '06-vista-general');

    // La ficha (en móvil, «Seguir en») vuelve a la parada activa sin navegar y
    // no deja caer el foco: en escritorio, al título del relato; en móvil, a su
    // tarjeta.
    const url = page.url();
    if (desktop) {
      await ficha.press('Enter');
      await expect(ficha).toBeHidden();
      await expect(leyenda).toBeHidden();
      await expect(page.locator('#stop-panel-content')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 2, name: 'Aterrizamos y recogemos el coche' }).last(),
      ).toBeFocused();
    } else {
      await page.getByRole('button', { name: 'Seguir en Aeropuerto de Keflavík' }).press('Enter');
      await expect(page.getByRole('button', { name: 'Abrir el relato de Aeropuerto de Keflavík' })).toBeFocused();
    }
    await expect(todo).toHaveAttribute('aria-pressed', 'false');
    expect(page.url()).toBe(url);

    // Siguiente también sale de la vista general, en la parada siguiente.
    // A altura de media, la hoja deja los botones del mapa a la vista.
    await todo.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=hveragerdi$/);
    await expect(todo).toHaveAttribute('aria-pressed', 'false');

    // «Parada actual» también sale de la vista general.
    await todo.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'true');
    await parada.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'false');
    await expect(siguiente).toHaveCount(1);

    // Y Esc, también.
    await todo.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(todo).toHaveAttribute('aria-pressed', 'false');
  });
});

/**
 * Capturas al tamaño de las referencias del diseño (1440×900 y 390×844), para
 * compararlas a ojo con `test-results/rediseno-referencia`.
 */
test.describe('capturas de referencia', () => {
  test('paradas y vista general al tamaño del diseño', async ({ page }, testInfo) => {
    const desktop = testInfo.project.name === 'escritorio';
    await page.setViewportSize(desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 });

    for (const stop of ['thingvellir', 'gullfoss', 'kerid']) {
      await openTrip(page, `?stop=${stop}`);
      await expectMapPainted(page, stop);
      await expectAttributionClear(page, stop);
      await shoot(page, testInfo, `ref-${stop}`);
    }

    // Kerið sigue abierta: la hoja a media altura en móvil.
    if (!desktop) {
      await openSheet(page);
      await page.waitForTimeout(500);
      await expectAttributionClear(page, 'kerid, hoja a media altura');
      await shoot(page, testInfo, 'ref-kerid-media');
    }

    await page.getByRole('button', { name: 'Vista general' }).click();
    await chooseBasemap(page, desktop, 'Mapa');
    await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectMapPainted(page, 'de la vista general');
    await expectAttributionClear(page, 'vista general');
    await shoot(page, testInfo, 'ref-vista-general-positron');
  });
});

test.describe('viaje que no existe', () => {
  test('la API responde 404 y la página lo dice', async ({ page }) => {
    await page.goto('/t/no-existe');

    await expect(page.getByRole('heading', { name: 'Viaje no encontrado' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a la portada' })).toBeVisible();
  });
});
