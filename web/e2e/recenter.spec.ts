import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** «Centrar», el chip «Viaje» y la línea de capítulo de la hoja, con dedos de verdad (CDP). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** Con foto en la primera parada, que abre capítulo. */
const trip = structuredClone(islandiaTripView);
const [chapter] = trip.itinerary.chapters;
const first = chapter?.stops[0];
if (chapter === undefined || first === undefined) throw new Error('Faltan paradas');
first.photos = [
  { src: '/media/00000000-0000-4000-8000-000000000001/large', caption: 'Pie de foto', date: null, focus: null, width: 2048, height: 1365 },
];

interface Point {
  x: number;
  y: number;
}

async function open(page: Page, query = `?stop=${first?.slug}`): Promise<CDPSession> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: trip });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  // Teselas fijas: saber si el mapa se ha asentado no depende de la red.
  await page.route('**/World_Imagery/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/media/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto(`/t/islandia-2026${query}`);
  await expect(page.locator('[data-trip-layers]')).toBeAttached({ timeout: 30_000 });
  return page.context().newCDPSession(page);
}

const pill = (page: Page) => page.getByRole('button', { name: 'Centrar', exact: true });
const basemap = (page: Page) => page.getByRole('button', { name: /^Cambiar a / });
const days = (page: Page) => page.getByRole('navigation', { name: 'Días del viaje' });
const tripChip = (page: Page) => days(page).getByRole('button', { name: 'Viaje' });
const card = (page: Page) => page.getByRole('button', { name: `Abrir el relato de ${first.name}` });

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, i) => ({ ...point, id: i })) });

/** Dos fotogramas: sin esto, con la CPU cargada varios `touchmove` llegan juntos. */
const frame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Cada dedo recorre sus puntos y se para antes de soltar: sin inercia. */
async function gesture(page: Page, cdp: CDPSession, fingers: Point[][]): Promise<Buffer> {
  const [path = []] = fingers;
  const at = (leg: number, t: number) =>
    fingers.map((points) => {
      const a = points[leg] ?? { x: 0, y: 0 };
      const b = points[leg + 1] ?? a;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    });
  await touch(cdp, 'touchStart', at(0, 0));
  for (let leg = 0; leg < path.length - 1; leg++) {
    for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', at(leg, i / 6));
    await frame(page);
  }
  await page.waitForTimeout(200);
  await touch(cdp, 'touchMove', at(path.length - 1, 0));
  await touch(cdp, 'touchEnd', []);
  // «Centrar» se decide en el `moveend`, que llega después de soltar: sin esperar
  // a que el mapa se asiente, «no sale» pasaría siempre.
  return settled(page);
}

/**
 * El mapa, que ocupa la ventana entera. Nunca con la captura de un elemento:
 * Chromium redimensiona la ventana para hacerla (llega a dejarla en 1×1) y, si
 * con la CPU cargada se pinta un fotograma en medio, el mapa reencuadra la vista
 * general él solo y quita «Centrar».
 */
const shot = (page: Page) => page.screenshot();

/** Un punto del mapa libre, entre los días y lo de abajo. */
const free = (page: Page): Point => ({ x: (page.viewportSize()?.width ?? 0) / 2, y: 200 });

/**
 * Arrastra el mapa `dx, dy`. El dedo se aleja antes 40 px y vuelve: Chrome no
 * entrega los movimientos de unos pocos píxeles y un roce no movería nada.
 */
const drag = (page: Page, cdp: CDPSession, dx: number, dy: number) => {
  const from = free(page);
  return gesture(page, cdp, [[from, { x: from.x + 40, y: from.y }, { x: from.x + dx, y: from.y + dy }]]);
};

/** Un desvío pequeño: se comprueba que el mapa se ha movido, o no probaría nada. */
async function nudge(page: Page, cdp: CDPSession, dx: number, dy: number): Promise<void> {
  const before = await settled(page);
  const after = await drag(page, cdp, dx, dy);
  expect(after.equals(before), 'el mapa no se ha movido').toBe(false);
}

const pinch = (page: Page, cdp: CDPSession, from: number, to: number) => {
  const { x, y } = free(page);
  return gesture(page, cdp, [
    [{ x: x - from, y }, { x: x - to, y }],
    [{ x: x + from, y }, { x: x + to, y }],
  ]);
};

/** La cámara ha llegado: el mapa deja de cambiar. Devuelve su última captura. */
async function settled(page: Page): Promise<Buffer> {
  let previous: Buffer = Buffer.from([]);
  await expect
    .poll(
      async () => {
        const next = await shot(page);
        const same = next.equals(previous);
        previous = next;
        return same;
      },
      { intervals: [400], timeout: 30_000 },
    )
    .toBe(true);
  return previous;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no se ve');
  return box;
}

async function expectClear(page: Page, others: Locator[]): Promise<void> {
  const a = await boxOf(pill(page));
  for (const other of others) {
    const b = await boxOf(other);
    const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    expect(apart, `«Centrar» tapa ${other.toString()}`).toBe(true);
  }
}

test.describe('móvil', () => {
  test.skip(({ isMobile }) => !isMobile, 'Gestos táctiles.');

  test('«Centrar» sale al arrastrar el mapa, reencuadra y desaparece', async ({ page }) => {
    const cdp = await open(page);
    await expect(pill(page)).toHaveCount(0);
    await nudge(page, cdp, 10, 10);
    // Un desvío pequeño sigue encuadrado.
    await expect(pill(page)).toHaveCount(0);

    await drag(page, cdp, -140, 60);
    await expect(pill(page)).toBeVisible();
    await expectClear(page, [page.locator('.maplibregl-ctrl-attrib'), days(page), card(page), basemap(page)]);

    await pill(page).tap();
    await expect(pill(page)).toHaveCount(0);
    await settled(page);
    await expect(pill(page)).toHaveCount(0);
    // La parada ha vuelto a su sitio: otro desvío pequeño no la saca.
    await nudge(page, cdp, 10, 10);
    await expect(pill(page)).toHaveCount(0);
  });

  test('«Centrar» sale al pellizcar, hacia dentro o hacia fuera', async ({ page }) => {
    const cdp = await open(page);
    for (const [from, to] of [[40, 130], [130, 40]] as const) {
      await pinch(page, cdp, from, to);
      await expect(pill(page)).toBeVisible();
      await pill(page).tap();
      await expect(pill(page)).toHaveCount(0);
      await settled(page);
    }
  });

  // Uno por botón: los dos seguidos no caben en el plazo de un test con la CPU cargada.
  for (const [button, control] of [['«Centrar»', pill], ['«Viaje»', tripChip]] as const) {
    test(`en la vista general ${button} vuelve a encuadrar la ruta`, async ({ page }) => {
      const cdp = await open(page);
      await tripChip(page).tap();
      await expect(tripChip(page)).toHaveAttribute('aria-pressed', 'true');
      await nudge(page, cdp, 10, 10);
      await expect(pill(page)).toHaveCount(0);

      await drag(page, cdp, -150, 40);
      await expect(pill(page)).toBeVisible();
      await expectClear(page, [page.locator('.maplibregl-ctrl-attrib'), days(page), page.getByRole('region', { name: 'Islandia' })]);
      await control(page).tap();
      await expect(pill(page)).toHaveCount(0);
      await expect(tripChip(page)).toHaveAttribute('aria-pressed', 'true');
      // `nudge` espera primero a que la cámara llegue.
      await nudge(page, cdp, 10, 10);
      await expect(pill(page)).toHaveCount(0);
    });
  }

  for (const [width, height] of [[360, 640], [390, 844]] as const) {
    test(`a ${width}×${height}, de la parada a «Viaje» la ruta se da por encuadrada donde está`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const cdp = await open(page);
      await settled(page);
      await tripChip(page).tap();
      await settled(page);
      await nudge(page, cdp, 0, -10);
      await expect(pill(page)).toHaveCount(0);
      // Lo que separa el centro de las tarjetas del de la ficha del viaje: con ese
      // desvío la ruta ya no está en su sitio.
      await drag(page, cdp, 0, 10 - (Math.min(484, height - 304) - 160) / 2);
      await expect(pill(page)).toBeVisible();
    });
  }

  test('ni los encuadres propios, ni la hoja, ni girar el móvil sacan «Centrar»', async ({ page }) => {
    const cdp = await open(page);
    const height = page.viewportSize()?.height ?? 0;
    const check = async () => {
      await settled(page);
      await expect(pill(page)).toHaveCount(0);
    };
    await days(page).getByRole('button', { name: 'Día 2', exact: true }).tap();
    await check();
    await tripChip(page).tap();
    await check();
    await days(page).getByRole('button', { name: 'Día 1', exact: true }).tap();
    await check();
    await card(page).tap();
    await check();
    const grabber = await boxOf(page.getByRole('button', { name: 'Ampliar el relato' }));
    const from = { x: grabber.x + grabber.width / 2, y: grabber.y + grabber.height / 2 };
    await gesture(page, cdp, [[from, { x: from.x, y: 20 }]]);
    await expect(page.getByRole('button', { name: 'Reducir el relato' })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar el relato' }).tap();
    await check();
    await page.setViewportSize({ width: 667, height: 375 });
    await check();
    await page.setViewportSize({ width: 390, height });
    await check();
  });

  test('abrir la hoja o cambiar de parada reencuadra y quita «Centrar»', async ({ page }) => {
    const cdp = await open(page);
    await drag(page, cdp, -140, 60);
    await expect(pill(page)).toBeVisible();
    await card(page).tap();
    await expect(pill(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cerrar el relato' }).tap();
    await settled(page);
    await drag(page, cdp, -140, 60);
    await days(page).getByRole('button', { name: 'Día 2', exact: true }).tap();
    await expect(pill(page)).toHaveCount(0);
  });

  test('con teclado, «Centrar» no roba el foco y al usarlo lo deja en capas', async ({ page }) => {
    const cdp = await open(page);
    await tripChip(page).focus();
    await drag(page, cdp, -140, 60);
    await expect(pill(page)).toBeVisible();
    await expect(pill(page)).not.toBeFocused();
    await pill(page).focus();
    await page.keyboard.press('Enter');
    await expect(pill(page)).toHaveCount(0);
    await expect(basemap(page)).toBeFocused();
  });

  test('si «Centrar» tiene el foco y se va por otra vía, el foco pasa a capas; al salir se anuncia', async ({ page }) => {
    const cdp = await open(page);
    const notice = page.getByRole('status').filter({ hasText: 'Centrar' });
    await expect(notice).toHaveCount(0);
    await drag(page, cdp, -140, 60);
    await expect(notice).toHaveText('Mapa movido. Botón Centrar disponible.');
    await pill(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(pill(page)).toHaveCount(0);
    await expect(basemap(page)).toBeFocused();
    await expect(notice).toHaveCount(0);
  });

  test('en apaisado y en una ventana baja «Centrar» no tapa nada', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    const cdp = await open(page);
    const from = { x: 330, y: 150 };
    await gesture(page, cdp, [[from, { x: from.x - 200, y: from.y }]]);
    await expect(pill(page)).toBeVisible();
    await expectClear(page, [page.locator('.maplibregl-ctrl-attrib'), days(page), card(page), basemap(page)]);
  });

  for (const [width, height] of [[360, 640], [390, 844]] as const) {
    test(`a ${width}×${height} la primera parada de un capítulo enseña su foto`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await card(page).tap();
      const panel = page.locator('#stop-panel-content');
      const line = panel.getByRole('region', { name: `Capítulo ${chapter.title}` });
      await expect(line).toContainText(`Capítulo 1 de ${trip.itinerary.chapters.length} · ${chapter.title}`);
      const photo = page.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
      await expect.poll(async () => Math.round((await boxOf(page.locator('[data-sheet]'))).height)).toBe(Math.min(484, height - 304));
      const shown = async () => {
        const [a, b] = [await boxOf(photo), await boxOf(panel)];
        return (Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)) / a.height;
      };
      // Sin desplazar nada: entera donde hay alto y casi entera en el móvil bajo.
      await expect.poll(shown).toBeGreaterThan(height > 700 ? 0.99 : 0.8);
      expect((await boxOf(line)).y).toBeGreaterThanOrEqual((await boxOf(photo)).y + (await boxOf(photo)).height);
    });
  }
});

test('el escritorio conserva sus botones y no tiene «Centrar»', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Es el escritorio.');
  await open(page);
  await page.mouse.move(900, 400);
  await page.mouse.down();
  await page.mouse.move(600, 450, { steps: 5 });
  await page.mouse.up();
  await expect(pill(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vista general' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Centrar en la parada actual' })).toBeVisible();
});
