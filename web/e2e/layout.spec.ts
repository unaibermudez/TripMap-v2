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
  const regions = {
    mapa: page.locator('canvas.maplibregl-canvas'),
    panel: page.getByRole('complementary', { name: 'Detalle de la parada' }),
    cuenta: page.getByRole('link', { name: 'Entrar' }),
    // En móvil, con la hoja recogida, abajo van las tarjetas.
    tarjetas: page.getByRole('navigation', { name: 'Paradas del viaje' }),
    // Tiene que seguir viéndose entera: es la condición de uso del basemap
    // activo (§2.3). Que no la tape ninguna placa lo mira `expectAttributionClear`.
    atribucion: page.locator('.maplibregl-ctrl-attrib-inner'),
  };

  // En móvil la portada no tiene ni detalle ni tarjetas: lo que no está no se mide.
  for (const [nombre, locator] of Object.entries(regions)) {
    if (nombre !== 'mapa' && nombre !== 'atribucion' && (await locator.count()) === 0) continue;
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
    // El panel de escritorio o la hoja de la parada.
    tarjeta: page.getByRole('complementary', { name: 'Detalle de la parada' }),
    cuenta: page.getByRole('link', { name: 'Entrar' }),
    // Los botones de abajo a la derecha.
    controles: page.locator('[data-map-controls]'),
    tarjetas: page.getByRole('navigation', { name: 'Paradas del viaje' }),
    // Solo en móvil: el buscador, los días y la hoja del viaje.
    buscador: page.getByRole('button', { name: /^Buscar en / }),
    dias: page.getByRole('navigation', { name: 'Días del viaje' }),
    fichaViaje: page.getByRole('region', { name: 'Islandia' }),
  };
}

const fichaViaje = (page: Page) => page.getByRole('region', { name: 'Islandia' });

/** En móvil la vista general es el chip «Viaje»; en escritorio, además, su botón. */
const vistaGeneral = (page: Page, isMobile: boolean) =>
  isMobile
    ? page.getByRole('navigation', { name: 'Días del viaje' }).getByRole('button', { name: 'Viaje' })
    : page.getByRole('button', { name: 'Vista general' });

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

/** Ninguna pareja de placas se toca. Una sin caja (oculta) no cuenta. */
async function expectNoOverlaps(page: Page, estado: string): Promise<void> {
  const { tarjeta, controles, dias, cuenta } = overlays(page);
  const named = {
    controles,
    tarjeta,
    dias,
    cuenta,
    atribucion: page.locator('.maplibregl-ctrl-attrib'),
  };
  const boxes: [string, Box][] = [];
  for (const [nombre, locator] of Object.entries(named)) {
    const box = await locator.boundingBox();
    expect(box, `${nombre} sin caja (${estado})`).not.toBeNull();
    if (box !== null) boxes.push([nombre, box]);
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
async function boxOf(locator: Locator, nombre: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${nombre} sin caja`).not.toBeNull();
  return box ?? { x: 0, y: 0, width: 0, height: 0 };
}

/**
 * Vista general en escritorio: el panel, a todo el alto y pegado a la izquierda;
 * los días y la cuenta arriba y la columna de controles abajo, en lo que deja.
 */
async function expectOverviewLayout(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  if (viewport === null) return;
  const right = viewport.width - 12;
  const { tarjeta, controles, dias, cuenta } = overlays(page);

  const panel = await boxOf(tarjeta, 'panel');
  expect([panel.x, panel.y, panel.height]).toEqual([0, 0, viewport.height]);
  expect(panel.width).toBe(viewport.width < 1140 ? 360 : 408);

  const column = await boxOf(controles, 'controles');
  expect(column.x + column.width, 'los controles van a la derecha').toBeCloseTo(viewport.width - 16, 0);
  expect(column.y + column.height).toBeCloseTo(viewport.height - 32, 0);

  // Si los días no caben, la fila empieza por la flecha.
  const arrow = page.getByRole('button', { name: 'Días anteriores' });
  const days = await boxOf((await arrow.count()) > 0 ? arrow : dias, 'días');
  expect(days.x).toBe(panel.width + 12);
  expect(days.y).toBeLessThan(20);
  const account = await boxOf(cuenta, 'cuenta');
  expect(account.x + account.width, 'la cuenta va al margen derecho').toBeCloseTo(right, 0);
  expect(account.y).toBe(12);
}

/** El botón redondo que cambia al otro basemap. */
async function chooseBasemap(page: Page, label: 'Mapa' | 'Satélite') {
  await page.getByRole('button', { name: `Cambiar a ${label.toLowerCase()}` }).click();
}

/** Arrastra con el ratón el asa de la hoja de móvil `dy` px en vertical. */
async function dragGrabber(page: Page, dy: number): Promise<void> {
  const grabber = page.getByRole('button', { name: /^(Ampliar|Reducir) el relato$/ });
  // Espera a que la hoja acabe de encajar: `boundingBox` no lo hace.
  await grabber.hover();
  const box = await grabber.boundingBox();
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

/** Un dedo de verdad, con sus eventos táctiles y el desplazamiento del navegador. */
async function swipeLeft(page: Page, row: Locator): Promise<void> {
  const box = await row.boundingBox();
  if (box === null) throw new Error('sin carrusel');
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  await touch('touchStart', box.x + box.width * 0.8);
  for (let step = 1; step <= 10; step++) await touch('touchMove', box.x + box.width * (0.8 - 0.06 * step));
  // Quieto antes de soltar: sin impulso, avanza una sola tarjeta por muy cargada que vaya la máquina.
  await page.waitForTimeout(200);
  await touch('touchMove', box.x + box.width * 0.2);
  await touch('touchEnd');
}

test.describe('layout del viaje', () => {
  test('el mapa se pinta y nada se desborda', async ({ page }, testInfo) => {
    await openTrip(page);

    await expectMapPainted(page, 'del mapa');

    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'inicial');
    if (testInfo.project.name === 'escritorio') await expectNoOverlaps(page, 'inicial');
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

  test('las tres familias de letra están cargadas', async ({ page }) => {
    // El título a la vista, en serif, es el de la portada.
    await openTrip(page, '');
    // En la portada nada va en mono y el navegador no la pide solo:
    // se pide aquí, que comprueba igual que se sirve.
    await page.evaluate(() => document.fonts.load('400 16px "IBM Plex Mono"'));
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
    await expect(panel.getByText('Þingvellir', { exact: true })).toBeVisible();
    await expect(panel.getByText('Jueves 30 de abril', { exact: true })).toBeVisible();
    await expect(panel.getByText('Día 2, parada 4 de 30', { exact: true })).toBeVisible();
    await expect(panel.getByText(/^([\d.,]+ km en coche|En coche) desde Cráter Kerið$/)).toBeVisible();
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
    // Todo lo de la parada se desplaza junto, foto incluida.
    const scroller = page.locator('#stop-panel-content');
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
    let tripRequests = 0;
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/public/trips/')) tripRequests += 1;
    });

    // Con la hoja del móvil abierta, cambiar de parada no añade entradas.
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await page.keyboard.press('ArrowRight');
    await expect(page).not.toHaveURL(/\?stop=gullfoss$/);

    await page.goBack();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    if (isMobile) await openSheet(page);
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
    await expect(vistaGeneral(page, isMobile)).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // El cierre sale con el foco en su título, y de él se puede volver a la portada
    // y seguir en la última parada.
    await expect(page.getByRole('heading', { name: 'Aquí termina Islandia' })).toBeFocused();
    const closing = page.getByRole('region', { name: 'Aquí termina Islandia' });
    await expect(closing).toContainText('30 paradas en 11 días');
    await closing.getByRole('button', { name: 'Volver a la portada' }).click();
    await page.getByRole('button', { name: /^Seguir en Aeropuerto de Keflavík/ }).click();
    await expect(page).toHaveURL(/\?stop=keflavik-regreso$/);
    await expect(closing).toHaveCount(0);
  });
});

test.describe('panel de escritorio', () => {
  test.skip(({ isMobile }) => isMobile === true, 'en móvil son las hojas');

  test('la cabecera dice la parada al desplazar y las flechas desplazan sin foco dentro', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openTrip(page, '?stop=thingvellir');
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    const scroller = page.locator('#stop-panel-content');
    const top = () => scroller.evaluate((element) => element.scrollTop);
    await expect(panel.getByRole('button', { name: 'Paradas', exact: true })).toBeVisible();

    await page.keyboard.press('ArrowDown');
    await expect.poll(top).toBe(40);
    await page.keyboard.press('PageDown');
    await expect.poll(top).toBeGreaterThan(300);
    await expect(panel.getByRole('button', { name: 'Paradas: Þingvellir' })).toBeVisible();
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    await expect.poll(top).toBe(0);
  });

  test('«Paradas» lleva a la lista con la fila de la que se viene a la vista', async ({ page }) => {
    await openTrip(page, '?stop=seljalandsfoss');
    await page.getByRole('button', { name: 'Paradas', exact: true }).press('Enter');
    const row = fichaViaje(page).locator('[aria-current="true"]');
    await expect(row).toContainText('Seljalandsfoss');
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { level: 1, name: 'Islandia' })).toBeFocused();
  });

  test('pulsar la foto abre la galería', async ({ page }) => {
    await openTrip(page, '?stop=thingvellir');
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await panel.getByRole('figure').getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click({ position: { x: 40, y: 40 } });
    await expect(page.getByRole('dialog', { name: 'Fotos de Þingvellir' })).toBeVisible();
  });
});

test.describe('galería a pantalla completa', () => {
  test('se abre desde la foto, pasa fotos sin tocar la URL y Esc la cierra', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'La de móvil se prueba en photo-viewer.spec.ts.');
    // Al tamaño del diseño (Galeria), para la captura de referencia.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTrip(page, '?stop=thingvellir');
    await expectMapPainted(page, 'bajo la galería');

    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    const fullscreen = panel.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
    const gallery = page.getByRole('dialog', { name: 'Fotos de Þingvellir' });
    const counter = (n: number) => gallery.getByText(`Foto ${n} de 6`, { exact: true });
    const thumbs = gallery.getByRole('button', { name: /^Foto \d+/ });
    const previous = gallery.getByRole('button', { name: 'Foto anterior' });
    const next = gallery.getByRole('button', { name: 'Foto siguiente' });

    await expect(gallery).toBeHidden();
    const url = page.url();
    const historyLength = await page.evaluate(() => window.history.length);

    // Una placa que tiene que esconderse tras la galería.
    const tripTitle = panel.getByRole('button', { name: 'Paradas' });
    // Los del mapa grande: en escritorio la galería trae su minimapa.
    const attribution = page.locator('.maplibregl-ctrl-attrib:not(dialog *)');
    await expect(tripTitle).toBeVisible();

    await fullscreen.click();
    await expect(gallery).toBeVisible();
    // Detrás del velo solo queda el mapa, como en el diseño: sin placas. Su
    // atribución la lleva el minimapa.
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

    await next.click();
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
      minimapa: minimap,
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
    const map = await boxOf(minimap, 'minimapa');
    for (const [nombre, locator] of Object.entries({
      pie: photoFigure.locator('figcaption'),
      miniaturas: thumbs.first().locator('..'),
    })) {
      expect(intersects(map, await boxOf(locator, nombre)), `el minimapa pisa ${nombre}`).toBe(false);
    }
    // Sin el ratón encima de «Foto siguiente», que saldría con su fondo de hover.
    await page.mouse.move(0, 0);
    // El minimapa es otro MapLibre: se espera a que pinte sus teselas.
    const minimapCanvas = gallery.getByRole('region', { name: 'Ubicación de Þingvellir en el mapa' });
    await expect
      .poll(async () => (await minimapCanvas.screenshot()).byteLength, {
        message: 'el minimapa parece en blanco',
        timeout: 30_000,
      })
      .toBeGreaterThan(CANVAS_BLANK_BYTES / 4);
    await page.waitForLoadState('networkidle');
    await shoot(page, testInfo, 'ref-galeria');

    // Sin dar la vuelta en los extremos.
    await thumbs.first().click();
    await page.keyboard.press('ArrowLeft');
    await expect(counter(1)).toBeVisible();
    await thumbs.last().click();
    await page.keyboard.press('ArrowRight');
    await expect(counter(6)).toBeVisible();
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    // Desactivado con `aria-disabled`: Playwright no lo pulsa sin `force`.
    await next.click({ force: true });
    await expect(counter(6)).toBeVisible();
    await previous.click();
    await expect(counter(5)).toBeVisible();
    await expect(next).not.toHaveAttribute('aria-disabled');
    await thumbs.first().click();
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await thumbs.nth(2).click();
    await expect(counter(3)).toBeVisible();

    // Pasar fotos no es navegar: ni URL ni historial, salvo la entrada de la
    // propia galería, para que «atrás» la cierre.
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength + 1);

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
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength + 1);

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
      await chooseBasemap(page, 'Mapa');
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
});

test.describe('escritorio estrecho', () => {
  test.skip(({ isMobile }) => isMobile === true, 'solo aplica a escritorio');

  test('el panel se estrecha y nada se pisa', async ({ page }, testInfo) => {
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

    // El satélite es el basemap de partida (§2.3): el botón ofrece el otro.
    await expect(page.getByRole('button', { name: 'Cambiar a mapa' })).toBeVisible();

    await chooseBasemap(page, 'Mapa');

    // La atribución de OSM/CARTO es la señal de que el style de Positron ha
    // cargado, igual que la de Esri lo es para el satélite.
    await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: /OpenStreetMap/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Esri/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cambiar a satélite' })).toBeVisible();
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

    await chooseBasemap(page, 'Satélite');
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
      // Solo elige lo que mueve la persona: esto es una rueda o un trackpad.
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaX: 100, bubbles: true }));
      scroller.scrollTo({ left: card.offsetLeft - (scroller.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
    }, index);
  const historyLength = (page: Page) => page.evaluate(() => window.history.length);

  test('deslizar cambia de parada y deja una sola entrada en el historial', async ({ page }, testInfo) => {
    await openTrip(page, '?stop=thingvellir');
    const active = carouselOf(page).getByRole('button', { name: /^Abrir el relato de / });
    await expect(active).toHaveAccessibleName('Abrir el relato de Þingvellir');
    await expect(active).toContainText('Jue 30 abr · 4 de 30');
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

  test('tocar la activa cuando solo asoma la centra, y el siguiente toque la abre', async ({ page }) => {
    await openTrip(page, '?stop=thingvellir');
    const active = carouselOf(page).getByRole('button', { name: 'Abrir el relato de Þingvellir' });
    await expect(active).toBeInViewport({ ratio: 1 });
    // Todo en la misma tarea: se toca antes de que el carrusel dé el desliz por terminado.
    await page.getByTestId('stop-carousel').evaluate((scroller) => {
      const card = scroller.querySelector<HTMLElement>('[aria-current="true"]');
      if (card === null) throw new Error('sin tarjeta activa');
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaX: 100, bubbles: true }));
      scroller.style.scrollSnapType = 'none';
      scroller.scrollBy({ left: card.offsetWidth * 0.9, behavior: 'instant' });
      card.click();
      scroller.style.scrollSnapType = '';
    });
    await expect(active).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
    await expect(page.locator('#stop-panel-content')).toHaveCount(0);

    await active.click();
    await expect(page.locator('#stop-panel-content')).toHaveCount(1);
  });

  test('con la letra del navegador al 200 % el nombre de la parada se lee entero', async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    // El ajuste del navegador, no un `font-size` en la página: también mueve las media queries en `em`.
    await session.send('Page.enable');
    for (const [size, height] of [
      [16, 25],
      [32, 50],
    ] as const) {
      await session.send('Page.setFontSizes', { fontSizes: { standard: size } });
      await openTrip(page, '?stop=keflavik');
      const card = carouselOf(page).getByRole('button', { name: /^Abrir el relato de / });
      const name = card.locator('.font-serif');
      await expect(name).toBeVisible();
      // Con el enlace directo la tarjeta ya está en la parada, crecida: la foto es vertical y a
      // 727 de alto se queda en 321, dejando 264 de mapa; más 142 de texto.
      expect((await card.boundingBox())?.height).toBe(463);
      // Ni recortado a lo ancho ni aplastado, y lo de debajo sigue dentro de la tarjeta.
      const measured = await card.evaluate((element) => {
        const title = element.querySelector<HTMLElement>('.font-serif');
        const column = title?.parentElement;
        if (title === null || column === null || column === undefined) throw new Error('sin nombre');
        const last = column.lastElementChild?.getBoundingClientRect();
        return {
          cut: title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight + 1,
          height: title.getBoundingClientRect().height,
          below: (last?.bottom ?? 0) - element.getBoundingClientRect().bottom,
        };
      });
      expect(measured.below).toBeLessThanOrEqual(0);
      if (size === 32) expect(measured.cut).toBe(false);
      expect(measured.height).toBeGreaterThanOrEqual(25);
      expect(measured.height).toBeLessThanOrEqual(height);
      // La página no se ensancha con el carrusel.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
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

  test('volver a la parada antes de que el carrusel se mueva no deja que acabe en la otra', async ({ page }) => {
    await openTrip(page, '?stop=gullfoss');
    // Las dos teclas en la misma tarea, sin un fotograma entre medias: es lo que pasa en un móvil
    // lento al pasar de parada y pulsar «atrás» enseguida.
    await page.evaluate(async () => {
      for (const key of ['ArrowRight', 'ArrowLeft']) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key }));
        await new Promise((resolve) => setTimeout(resolve));
      }
    });
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Gullfoss' })).toBeInViewport({ ratio: 1 });
  });

  test('un desplazamiento que no hace la persona no cambia de parada, tampoco tras tocar', async ({ page }) => {
    await openTrip(page, '?stop=gullfoss');
    const active = carouselOf(page).getByRole('button', { name: 'Abrir el relato de Gullfoss' });
    await expect(active).toBeInViewport({ ratio: 1 });
    // Lo que hace Chrome con un salto en marcha que se creía cancelado: sigue hasta la otra tarjeta.
    await page.getByTestId('stop-carousel').evaluate((scroller) => {
      scroller.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const [, gullfoss, uthlid] = scroller.children as unknown as HTMLElement[];
      scroller.scrollBy({ left: uthlid!.offsetLeft - gullfoss!.offsetLeft, behavior: 'instant' });
    });
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(active).toBeInViewport({ ratio: 1 });
  });

  test('deslizar con el dedo cambia de parada, también tras colocarse el carrusel solo', async ({ page }) => {
    await openTrip(page, '?stop=thingvellir');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Gullfoss' })).toBeInViewport({ ratio: 1 });
    await swipeLeft(page, page.getByTestId('stop-carousel'));
    await expect(page).toHaveURL(/\?stop=uthlid$/);
  });

  test('si un salto del carrusel acaba en otro sitio, lo repite', async ({ page }) => {
    await openTrip(page, '?stop=keflavik');
    // Lo que hace Chrome al lanzar un salto con otro desplazamiento en marcha: acaba pasado de largo.
    await page.getByTestId('stop-carousel').evaluate((scroller) => {
      const scrollTo = scroller.scrollTo.bind(scroller);
      let first = true;
      scroller.scrollTo = ((options: ScrollToOptions) => {
        scroller.style.scrollSnapType = first ? 'none' : '';
        scrollTo(first ? { ...options, left: (options.left ?? 0) + 282 } : options);
        first = false;
      }) as typeof scroller.scrollTo;
    });
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=hveragerdi$/);
    await expect(carouselOf(page).getByRole('button', { name: 'Abrir el relato de Camping de Hveragerði' })).toBeInViewport({ ratio: 1 });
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
    // La atribución entra con su propia transición: se mide cuando ya está quieta.
    await page.locator('.maplibregl-ctrl-attrib').hover();
    await expectAttributionClear(page, 'hoja a media altura');
    await shoot(page, testInfo, '03-hoja-media');

    await grabber.click();
    await expect(page.getByRole('button', { name: 'Reducir el relato' })).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => sheetHeightOf(page)).toBeGreaterThan(half + 100);
    // La atribución sube con la hoja: se mide cuando ya están quietas.
    await page.getByRole('button', { name: 'Reducir el relato' }).hover();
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

  test('en la vista general, una parada de cualquier capítulo lleva a ella y vuelven las tarjetas', async ({ page, isMobile }, testInfo) => {
    await openTrip(page);
    await vistaGeneral(page, isMobile).click();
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

    await expect(page.getByRole('heading', { level: 1, name: 'Islandia' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('once días')).toBeVisible();
    if (!desktop) await expect(fichaViaje(page)).toContainText(/11 días · 30 paradas · [\d.]+ km en coche/);
    await expect(empezar).toBeVisible();
    // En escritorio es el panel, con las paradas por día.
    await expect(page.getByRole('complementary', { name: 'Detalle de la parada' })).toHaveCount(desktop ? 1 : 0);
    if (desktop) {
      await expect(fichaViaje(page)).toContainText(/11 días · 30 paradas · [\d.]+ km en coche/);
      await expect(fichaViaje(page)).toContainText('6 capítulos');
      // Sin parada de la que venir no se marca ninguna.
      await expect(fichaViaje(page).locator('[aria-current]')).toHaveCount(0);
    }
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'portada');
    await shoot(page, testInfo, '00-portada');

    await empezar.click();
    await expect(page).toHaveURL(/\?stop=keflavik$/);
    await expect(desktop ? page.getByRole('button', { name: /^Siguiente parada: / }) : carouselOf(page)).toBeVisible();
    await expect(empezar).toHaveCount(0);

    await page.goBack();
    await expect(empezar).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  });

  test('en escritorio, → empieza el viaje y una parada de la lista lleva a ella', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'el teclado es de escritorio');
    await openTrip(page, '');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=keflavik$/);

    await page.goBack();
    await fichaViaje(page).getByRole('button', { name: /^Seljalandsfoss/ }).click();
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeFocused();
  });
});

test.describe('vista general', () => {
  test('«Vista general» cambia la parada por el viaje entero, y se sale de ella', async ({
    page,
  }, testInfo) => {
    await openTrip(page);
    const desktop = testInfo.project.name === 'escritorio';
    const todo = vistaGeneral(page, !desktop);
    const parada = page.getByRole('button', { name: 'Centrar en la parada actual' });
    const seguir = page.getByRole('button', { name: 'Seguir en Aeropuerto de Keflavík' });
    const siguiente = page.getByRole('button', { name: /Siguiente/ });

    await expect(todo).toHaveAttribute('aria-pressed', 'false');
    if (desktop) await expect(parada).toHaveAttribute('aria-pressed', 'true');
    await expect(seguir).toHaveCount(0);

    await todo.click();
    await expect(todo).toHaveAttribute('aria-pressed', 'true');
    if (desktop) await expect(parada).toHaveAttribute('aria-pressed', 'false');
    // El viaje sustituye a la parada, navegación incluida, con los capítulos en la lista.
    await expect(fichaViaje(page)).toContainText('Círculo Dorado');
    await expect(fichaViaje(page)).toContainText('Costa Sur');
    await expect(seguir).toBeVisible();
    await expect(siguiente).toHaveCount(0);
    if (desktop) {
      await expect(fichaViaje(page).locator('[aria-current="true"]')).toContainText('Aeropuerto de Keflavík');
      await expectOverviewLayout(page);
    }
    await page.waitForTimeout(FLY_SETTLE_MS);
    await expectNothingOverflows(page);
    await expectAttributionClear(page, 'vista general');

    await chooseBasemap(page, 'Mapa');
    await expect(page.getByRole('link', { name: /CARTO/i })).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await expectMapPainted(page, 'de la vista general');
    await expectAttributionClear(page, 'vista general en Positron');
    await shoot(page, testInfo, '06-vista-general');

    // «Seguir en» vuelve a la parada activa sin navegar y no deja caer el foco:
    // en escritorio, al título del relato; en móvil, a su tarjeta.
    const url = page.url();
    await seguir.press('Enter');
    if (desktop) {
      await expect(seguir).toHaveCount(0);
      await expect(
        page.getByRole('heading', { level: 2, name: 'Aterrizamos y recogemos el coche' }).last(),
      ).toBeFocused();
    } else {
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

    // «Parada actual», que solo tiene el escritorio, también sale de la vista general.
    if (desktop) {
      await todo.click();
      await expect(todo).toHaveAttribute('aria-pressed', 'true');
      await parada.click();
      await expect(todo).toHaveAttribute('aria-pressed', 'false');
      await expect(siguiente).toHaveCount(1);
    }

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

    await vistaGeneral(page, !desktop).click();
    await chooseBasemap(page, 'Mapa');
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
