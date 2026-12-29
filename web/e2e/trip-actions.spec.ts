import { test, expect, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** Los botones de la vista general, la primera parada al empezar y la vista que la persona ha buscado. */

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MOBILE_SIZES = [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 320, height: 568 }];
const PUBLIC = '/t/islandia-2026';
const OWN = '/mis-viajes/t1/ver';
const TOKEN = 'k3Zp0wQ8vN1mXa5RtYb7LcD2eFgH4jUiOsWx9VnBqMo';

async function mockApi(page: Page, kind = islandiaTripView.kind, gullfoss?: string): Promise<void> {
  const chapters = islandiaTripView.itinerary.chapters.map((chapter) => ({
    ...chapter,
    stops: chapter.stops.map((stop) => (stop.slug === 'gullfoss' && gullfoss !== undefined ? { ...stop, name: gullfoss } : stop)),
  }));
  const view = { ...islandiaTripView, itinerary: { chapters } };
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const owner = new URL(page.url()).pathname.startsWith('/mis-viajes');
    if (path === '/auth/refresh') {
      return owner ? route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } }) : route.fulfill({ status: 204 });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: { ...view, kind } });
    if (path === `/public/shared/${TOKEN}`) return route.fulfill({ json: { ...view, visibility: 'LINK' } });
    if (path === '/trips/t1') return route.fulfill({ json: { ...islandiaTripView, visibility: 'PUBLIC' } });
    if (path === '/trips/t1/itinerary') return route.fulfill({ json: { chapters: islandiaTripView.itinerary.chapters } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  await page.route('**/World_Imagery/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/media/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const strip = (page: Page) => page.locator('[data-trip-actions]');

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator('[data-trip-layers]')).toBeAttached({ timeout: 30_000 });
}

/** Deja Gullfoss como última parada vista. Se espera al guardado: navegar antes lo perdería. */
async function seeGullfoss(page: Page, url: string): Promise<void> {
  await open(page, `${url}?stop=gullfoss`);
  await expect.poll(() => page.evaluate(() => Object.values(window.localStorage))).toContain('gullfoss');
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no se ve');
  return box;
}

/** El principal a lo ancho y lo demás en una sola fila debajo, a la que se llega con el teclado. */
async function expectTwoRows(page: Page, main: string, others: string[]): Promise<void> {
  const primary = button(page, main);
  await expect(primary).toBeInViewport({ ratio: 1 });
  // La hoja cambia de alto un fotograma después de redimensionar: medir a la vez daría cajas de antes y de después.
  await expect
    .poll(() =>
      strip(page).evaluate(async (element) => {
        const before = element.getBoundingClientRect().y;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return element.getBoundingClientRect().y - before;
      }),
    )
    .toBe(0);
  const top = await boxOf(primary);
  const row = await boxOf(strip(page));
  const width = page.viewportSize()?.width ?? 0;
  expect(row.y).toBeGreaterThanOrEqual(top.y + top.height);
  expect(row.y + row.height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  const controls = strip(page).locator('button, a');
  await expect(controls).toHaveCount(others.length);
  for (const [index, name] of others.entries()) await expect(controls.nth(index)).toHaveAccessibleName(name);
  const boxes = await Promise.all((await controls.all()).map(boxOf));
  for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(48);
  // En el móvil, el principal a lo ancho y una sola fila; en el panel, con ratón, las que hagan falta.
  if (width < 768) {
    expect(top.width).toBeGreaterThanOrEqual(width - 33);
    for (const box of boxes) expect(box.y).toBe(boxes[0]?.y);
  }
  // Si no cabe, el último asoma.
  const last = boxes.at(-1);
  if (last !== undefined) expect(row.x + row.width - last.x).toBeGreaterThanOrEqual(12);
  await primary.focus();
  for (let i = 0; i < others.length; i++) await page.keyboard.press('Tab');
  await expect(controls.last()).toBeFocused();
  await expect(controls.last()).toBeInViewport({ ratio: 1 });
  await strip(page).evaluate((element) => element.scrollTo({ left: 0 }));
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
}

for (const { name, url, kind, extra } of [
  { name: 'itinerario', url: PUBLIC, kind: 'TEMPLATE' as const, extra: ['Copiar y editar', 'Compartir el viaje'] },
  { name: 'viaje-publico', url: PUBLIC, kind: 'JOURNEY' as const, extra: ['Copiar y editar', 'Compartir el viaje'] },
  { name: 'viaje', url: OWN, kind: islandiaTripView.kind, extra: ['Editar', 'Compartir el viaje'] },
]) {
  test(`vista general de ${name}: un botón principal y el resto en una fila`, async ({ page, isMobile }) => {
    await mockApi(page, kind);
    const sizes = isMobile ? MOBILE_SIZES : [{ width: 1440, height: 900 }];
    const shoot = async (state: string) => {
      for (const size of sizes) {
        await page.setViewportSize(size);
        await expect(button(page, state === 'guardada' ? 'Seguir en Gullfoss' : 'Empezar el viaje')).toBeInViewport({ ratio: 1 });
        await expectTwoRows(page, state === 'guardada' ? 'Seguir en Gullfoss' : 'Empezar el viaje', state === 'guardada' ? ['Empezar el viaje', ...extra] : extra);
        await page.screenshot({ path: `e2e/screenshots/13-repaso/${name}-${state}-${size.width}x${size.height}.png` });
      }
    };
    await open(page, url);
    await shoot('sin-parada');
    await seeGullfoss(page, url);
    await open(page, url);
    await shoot('guardada');
  });
}

test('deslizar la fila de acciones no mueve ni cierra la hoja', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Gestos táctiles.');
  await mockApi(page, 'TEMPLATE');
  const cdp = await page.context().newCDPSession(page);
  // Con media altura, en la compacta y con las dos filas en la cabecera (apaisado).
  for (const size of [{ width: 360, height: 640 }, { width: 320, height: 568 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(size);
    await seeGullfoss(page, PUBLIC);
    await open(page, PUBLIC);
    const sheet = page.locator('[data-sheet]');
    const height = (await boxOf(sheet)).height;
    const row = await boxOf(strip(page));
    const from = { x: row.x + row.width - 20, y: row.y + row.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x - i * 12, y: from.y + i * 2 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => strip(page).evaluate((element) => element.scrollLeft), `${size.width}`).toBeGreaterThan(0);
    await expect(page.locator('[data-viewer]')).not.toHaveAttribute('data-dragging');
    expect((await boxOf(sheet)).height).toBe(height);
    await expect(button(page, 'Seguir en Gullfoss')).toBeVisible();
  }
});

for (const [name, stop] of [
  ['corto', 'Gullfoss'],
  ['muy largo', 'Cascada de Gullfoss y mirador del cañón del río Hvítá'],
] as const) {
  test(`con un nombre ${name}, ningún botón queda cortado a 320 px ni en apaisado`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'La ficha compacta es del móvil.');
    await mockApi(page, 'TEMPLATE', stop);
    await page.setViewportSize({ width: 320, height: 568 });
    await seeGullfoss(page, PUBLIC);
    for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(size);
      await open(page, PUBLIC);
      const primary = button(page, `Seguir en ${stop}`);
      await expect(primary).toBeInViewport({ ratio: 1 });
      const cut = await primary.locator('span').evaluate((span) => span.scrollWidth > span.clientWidth);
      expect(cut).toBe(name === 'muy largo');
      await page.screenshot({ path: `e2e/screenshots/13-repaso/nombre-${name.replace(' ', '-')}-${size.width}x${size.height}.png` });
      // Lo que no cabe asoma.
      const row = await boxOf(strip(page));
      expect(row.x + row.width - (await boxOf(strip(page).locator('button, a').nth(1))).x).toBeGreaterThanOrEqual(12);
      await primary.focus();
      for (const control of await strip(page).locator('button, a').all()) {
        await page.keyboard.press('Tab');
        await expect(control).toBeFocused();
        // Sin el redondeo de los medios píxeles.
        await expect(control).toBeInViewport({ ratio: 0.99 });
      }
    }
  });
}

for (const { viewer, url, kind, saves } of [
  { viewer: 'un enlace secreto', url: `/s/${TOKEN}`, kind: islandiaTripView.kind, saves: false },
  { viewer: 'un itinerario', url: PUBLIC, kind: 'TEMPLATE' as const, saves: true },
  { viewer: 'el viaje propio', url: OWN, kind: islandiaTripView.kind, saves: true },
]) {
  for (const seen of [false, true]) {
    test(`en ${viewer} ${seen ? 'con' : 'sin'} parada vista, el botón principal se lee entero`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'La ficha compacta es del móvil.');
      await mockApi(page, kind);
      await page.setViewportSize({ width: 320, height: 568 });
      // El enlace secreto no guarda la parada: sigue ofreciendo empezar.
      if (seen && saves) await seeGullfoss(page, url);
      else if (seen) await open(page, `${url}?stop=gullfoss`);
      const name = seen && saves ? 'Seguir en Gullfoss' : 'Empezar el viaje';
      for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }, { width: 667, height: 375 }]) {
        await page.setViewportSize(size);
        await open(page, url);
        const primary = button(page, name);
        await expect(primary).toBeInViewport({ ratio: 1 });
        expect((await boxOf(primary)).width, `${size.width}`).toBeGreaterThanOrEqual(140);
        expect(await primary.locator('span').evaluate((span) => span.scrollWidth - span.clientWidth), `${size.width}`).toBe(0);
        for (const part of [page.locator('[data-sheet]'), ...(await strip(page).all())]) {
          const box = await boxOf(part);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(size.width);
          expect(box.y + box.height).toBeLessThanOrEqual(size.height);
        }
      }
    });
  }
}

test('en un enlace secreto, con un solo botón, la ficha compacta no deja hueco', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'La ficha compacta es del móvil.');
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApi(page);
  await open(page, `/s/${TOKEN}`);
  await expect(strip(page)).toHaveCount(0);
  const primary = await boxOf(button(page, 'Empezar el viaje'));
  const below = 568 - primary.y - primary.height;
  expect(below).toBeGreaterThanOrEqual(0);
  expect(below).toBeLessThanOrEqual(16);
});

test('«Empezar el viaje» guarda la primera parada aunque antes se saliera de la portada sin elegir', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Solo el escritorio sale de la portada sin elegir parada.');
  await mockApi(page);
  await seeGullfoss(page, PUBLIC);
  await open(page, PUBLIC);
  await button(page, 'Centrar en la parada actual').click();
  await expect(page).toHaveURL(/\?stop=/);
  await page.goBack();
  await button(page, 'Empezar el viaje').click();
  await expect(page).toHaveURL(/\?stop=/);
  const first = islandiaTripView.itinerary.chapters[0]?.stops[0]?.slug;
  await expect.poll(() => page.evaluate(() => Object.values(window.localStorage))).toContain(first);
  await open(page, PUBLIC);
  await expect(button(page, 'Empezar el viaje')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Seguir en / })).toHaveCount(0);
});

/** El mapa a la derecha del panel y a la izquierda de los controles. */
const mapShot = (page: Page) => page.screenshot({ clip: { x: 460, y: 80, width: 640, height: 560 } });

/** La primera captura que se repite: el vuelo ha terminado y el mapa está pintado. */
async function settled(shot: () => Promise<Buffer>): Promise<Buffer> {
  let last = await shot();
  await expect
    .poll(
      async () => {
        const previous = last;
        last = await shot();
        return last.equals(previous);
      },
      { intervals: [500], timeout: 20_000 },
    )
    .toBe(true);
  return last;
}

for (const [view, query] of [['en una parada', '?stop=gullfoss'], ['en la vista general', '']] as const) {
  test(`plegar el panel ${view} respeta el zoom de la persona`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'El panel es del escritorio.');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    // Sin los rótulos de fuera, lo que cambie entre dos capturas es la cámara.
    await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
    await open(page, `${PUBLIC}${query}`);
    const framed = await settled(() => mapShot(page));
    await button(page, 'Acercar').click();
    const zoomed = await settled(() => mapShot(page));
    expect(zoomed.equals(framed)).toBe(false);
    for (const action of ['Plegar el panel', 'Desplegar el panel']) {
      await button(page, action).click();
      await page.mouse.move(0, 0);
      expect((await settled(() => mapShot(page))).equals(zoomed), action).toBe(true);
    }
  });
}

/** Los píxeles que cambian de verdad: el redondeo del antialiasing no cuenta. */
const changed = (page: Page, a: Buffer, b: Buffer): Promise<number> =>
  page.evaluate(
    async (shots) => {
      const [first = [], second = []] = await Promise.all(
        shots.map(async (shot) => {
          const image = new Image();
          image.src = `data:image/png;base64,${shot}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d');
          context?.drawImage(image, 0, 0);
          return [...(context?.getImageData(0, 0, image.width, image.height).data ?? [])];
        }),
      );
      return first.filter((value, i) => Math.abs(value - (second[i] ?? 0)) > 8).length;
    },
    [a.toString('base64'), b.toString('base64')],
  );

/** El hueco de mapa de la vista general en móvil, que no cambia al perder alto. */
const gapShot = (page: Page) => page.screenshot({ clip: { x: 0, y: 120, width: 260, height: 120 } });

test.describe('al cambiar el alto de la ventana', () => {
  // A escala 1, dos fotogramas del mismo encuadre salen idénticos.
  test.use({ deviceScaleFactor: 1 });

  test('un arrastre que no saca «Centrar» no impide reencuadrar al girar', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Girar es del móvil.');
    const portrait = { width: 390, height: 844 };
    const landscape = { width: 667, height: 375 };
    await page.setViewportSize(portrait);
    await mockApi(page);
    await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
    await open(page, PUBLIC);
    const turn = async (size: typeof portrait) => {
      await page.setViewportSize(size);
      await expect.poll(async () => (await boxOf(page.locator('.maplibregl-canvas'))).height).toBe(size.height);
      return settled(() => page.screenshot());
    };
    const framedLandscape = await turn(landscape);
    const framed = await turn(portrait);

    // Con los dedos: se aleja y vuelve hasta quedarse a 20 px.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 200 }] });
    for (const x of [210, 220, 230, 240, 230, 220]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 200 }] });
    }
    await page.waitForTimeout(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await changed(page, await settled(() => page.screenshot()), framed)).toBeGreaterThan(0);
    await expect(button(page, 'Centrar')).toHaveCount(0);

    expect(await changed(page, await turn(landscape), framedLandscape)).toBe(0);
  });

  for (const moved of [true, false]) {
    test(`al perder 60 px de alto, el mapa ${moved ? 'movido se queda como estaba' : 'sin tocar se reencuadra'}`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'La barra del navegador y el teclado son del móvil.');
      await page.setViewportSize({ width: 390, height: 740 });
      await mockApi(page);
      await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
      await open(page, `${PUBLIC}?stop=gullfoss`);
      await button(page, 'Viaje').click();
      const framed = await settled(() => gapShot(page));
      const centre = button(page, 'Centrar');
      if (moved) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 200 }] });
        for (let i = 1; i <= 8; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 - i * 10, y: 200 }] });
        }
        // Parado antes de soltar: sin inercia.
        await page.waitForTimeout(200);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect(centre).toBeVisible();
      }
      const before = await settled(() => gapShot(page));
      expect((await changed(page, before, framed)) === 0).toBe(!moved);

      await page.setViewportSize({ width: 390, height: 680 });
      await expect.poll(async () => (await boxOf(page.locator('.maplibregl-canvas'))).height).toBe(680);
      expect(await changed(page, await settled(() => gapShot(page)), before)).toBe(0);
      await expect(centre).toHaveCount(moved ? 1 : 0);
    });
  }
});
