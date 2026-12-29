import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** La hoja del móvil y «Cómo llegar», con dedos de verdad (CDP) sobre la API simulada. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Cuatro fotos (la segunda sin pie) y un relato largo en la primera parada. */
const trip = structuredClone(islandiaTripView);
const stops = trip.itinerary.chapters.flatMap((chapter) => chapter.stops);
for (const stop of stops) stop.photos = [];
const [first] = stops;
if (first === undefined) throw new Error('Faltan paradas');
first.body = Array.from({ length: 12 }, (_, i) => `Párrafo ${i}. ${first.body}`).join('\n\n');
first.photos = [1, 2, 3, 4].map((n) => ({
  src: `/media/${id(n)}/large`,
  caption: n === 2 ? null : `Pie ${n}`,
  date: null,
  focus: null,
  width: 2048,
  height: 1365,
}));

interface Point {
  x: number;
  y: number;
}

async function mock(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: trip });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  await page.route('**/media/**', (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/png', body: PNG });
  });
  return requests;
}

const sheet = (page: Page) => page.locator('[data-sheet]');
const content = (page: Page) => page.locator('#stop-panel-content');
const card = (page: Page) => page.getByRole('button', { name: `Abrir el relato de ${first.name}` });
const viewer = (page: Page) => page.getByRole('dialog');
const hero = (page: Page) => page.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
const heightOf = async (page: Page) => Math.round((await sheet(page).boundingBox())?.height ?? 0);
const expectHeight = (page: Page, height: number) => expect.poll(() => heightOf(page)).toBe(height);
const scrollTop = (locator: Locator) => locator.evaluate((element) => element.scrollTop);

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[], timestamp?: number) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((point, i) => ({ ...point, id: i })),
    ...(timestamp === undefined ? {} : { timestamp }),
  });

/**
 * Un dedo de `from` en `dx, dy`. La velocidad la ponen las marcas de tiempo, no
 * lo que tarde CDP: rápido, 80 ms en total; lento, parado antes de soltar.
 */
async function swipe(
  cdp: CDPSession,
  from: Point,
  dx: number,
  dy: number,
  { slow = false, step = 0.016, end = 'touchEnd' as 'touchEnd' | 'touchCancel' | 'hold' } = {},
) {
  const now = Date.now() / 1000;
  const at = (i: number) => ({ x: from.x + (dx * i) / 5, y: from.y + (dy * i) / 5 });
  await touch(cdp, 'touchStart', [from], now);
  for (let i = 1; i <= 5; i++) await touch(cdp, 'touchMove', [at(i)], now + i * step);
  if (slow) await touch(cdp, 'touchMove', [{ x: at(5).x, y: at(5).y + 0.5 }], now + 0.6);
  if (end !== 'hold') await touch(cdp, end, [], now + (slow ? 0.62 : 5 * step + 0.005));
}

async function tap(cdp: CDPSession, locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no se ve');
  await touch(cdp, 'touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
  await touch(cdp, 'touchEnd', []);
}

async function centerOf(locator: Locator, fromTop?: number): Promise<Point> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no se ve');
  return { x: box.x + box.width / 2, y: box.y + (fromTop ?? box.height / 2) };
}

/** La hoja de la parada a media altura. */
async function openSheet(page: Page) {
  const requests = await mock(page);
  await page.goto(`/t/islandia-2026?stop=${first?.slug}`);
  await expect(card(page)).toBeVisible({ timeout: 30_000 });
  await card(page).tap();
  await expect(hero(page)).toBeVisible();
  const height = page.viewportSize()?.height ?? 0;
  const half = Math.min(484, height - 304);
  await expectHeight(page, half);
  return { requests, cdp: await page.context().newCDPSession(page), half, full: height - 56 };
}

/** A 360×640 la franja de capítulo deja la foto a medio ver: se desplaza antes de tocarla. */
async function shownHero(page: Page): Promise<Locator> {
  await hero(page).scrollIntoViewIfNeeded();
  return hero(page);
}

const header = (page: Page) => sheet(page).getByText(first.name, { exact: true });

for (const [width, height] of [[390, 844], [360, 640]] as const) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height } });
    test.skip(({ isMobile }) => !isMobile, 'Gestos táctiles.');

    test('un gesto corto y rápido en la cabecera pasa al siguiente encaje; lento, vuelve', async ({ page }) => {
      const { cdp, half, full } = await openSheet(page);
      const up = async (slow = false) => swipe(cdp, await centerOf(header(page)), 0, -60, { slow });
      const down = async (slow = false) => swipe(cdp, await centerOf(header(page)), 0, 60, { slow });

      await up(true);
      await expectHeight(page, half);
      await up();
      await expectHeight(page, full);
      await down(true);
      await expectHeight(page, full);
      await down();
      await expectHeight(page, half);
      await down();
      await expect(card(page)).toBeInViewport();
      await expect(hero(page)).toHaveCount(0);
    });

    test('desde el relato: arriba amplía, a medias desplaza y arriba del todo lo baja', async ({ page }) => {
      const { cdp, half, full } = await openSheet(page);
      const middle = () => centerOf(content(page));

      await swipe(cdp, await middle(), 0, -80);
      await expectHeight(page, full);
      expect(await scrollTop(content(page))).toBe(0);

      // Completa, el mismo gesto es del scroll.
      await swipe(cdp, await middle(), 0, -150, { slow: true });
      await expect.poll(() => scrollTop(content(page))).toBeGreaterThan(50);
      await expectHeight(page, full);

      // A medias manda el scroll aunque se tire hacia abajo.
      await content(page).evaluate((element) => (element.scrollTop = 300));
      await swipe(cdp, await middle(), 0, 80);
      await expect.poll(() => scrollTop(content(page))).toBeLessThan(300);
      await expectHeight(page, full);

      await content(page).evaluate((element) => (element.scrollTop = 0));
      await swipe(cdp, await middle(), 0, 80);
      await expectHeight(page, half);
      expect(await scrollTop(content(page))).toBe(0);

      // Ningún toque perdido después del gesto.
      await tap(cdp, sheet(page).getByRole('button', { name: 'Ampliar el relato' }));
      await expectHeight(page, full);
      await swipe(cdp, await middle(), 0, 80);
      await expectHeight(page, half);
      await swipe(cdp, await middle(), 0, 80);
      await expect(card(page)).toBeInViewport();
      await tap(cdp, card(page));
      await expectHeight(page, half);
    });

    test('la altura sigue al dedo sin transición, y un touchcancel o un segundo dedo no la rompen', async ({ page }) => {
      const { cdp, half, full } = await openSheet(page);
      const duration = () => sheet(page).evaluate((element) => getComputedStyle(element).transitionDuration);
      const middle = () => centerOf(content(page));
      expect(await duration()).toBe('0.2s');

      const from = await middle();
      // Se decide en el primer paso, ya fuera del margen de toque de Chrome: la hoja sube lo que quede.
      const hold = async () => {
        await touch(cdp, 'touchStart', [from]);
        await touch(cdp, 'touchMove', [{ x: from.x, y: from.y - 20 }]);
        await touch(cdp, 'touchMove', [{ x: from.x, y: from.y - 60 }]);
      };
      await hold();
      await expect.poll(duration).toBe('0s');
      await expectHeight(page, half + 40);
      await touch(cdp, 'touchCancel', []);
      await expectHeight(page, half);
      expect(await duration()).toBe('0.2s');

      // Un segundo dedo con la hoja ya en la mano no la mueve ni la suelta.
      await hold();
      const held = { x: from.x, y: from.y - 60 };
      await touch(cdp, 'touchStart', [held, { x: from.x + 60, y: from.y }]);
      await touch(cdp, 'touchMove', [held, { x: from.x + 60, y: from.y + 80 }]);
      await expectHeight(page, half + 40);
      await touch(cdp, 'touchEnd', []);
      await expect.poll(async () => [half, full].includes(await heightOf(page))).toBe(true);
      await expect.poll(duration).toBe('0.2s');

      // Dos dedos a la vez son un pellizco: ni hoja ni nada.
      const before = await heightOf(page);
      await touch(cdp, 'touchStart', [from, { x: from.x + 60, y: from.y }]);
      await touch(cdp, 'touchMove', [{ x: from.x, y: from.y - 60 }, { x: from.x + 60, y: from.y - 60 }]);
      await touch(cdp, 'touchEnd', []);
      expect(await heightOf(page)).toBe(before);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await duration()).toBe('0s');
    });

    test('un temblor diagonal al empezar no decide de quién es el gesto, y la hoja no salta', async ({ page }) => {
      const { cdp, half, full } = await openSheet(page);
      const from = await centerOf(content(page));
      const at = (dx: number, dy: number) => [{ x: from.x + dx, y: from.y + dy }];
      await touch(cdp, 'touchStart', at(0, 0));
      for (const [dx, dy] of [[1, 0], [3, 2], [4, -1]] as const) await touch(cdp, 'touchMove', at(dx, dy));
      await expectHeight(page, half);
      await touch(cdp, 'touchMove', at(4, -20));
      // Acaba de decidirse: la hoja sigue en su sitio.
      await expectHeight(page, half);
      await touch(cdp, 'touchMove', at(4, -60));
      await expectHeight(page, half + 40);
      await touch(cdp, 'touchEnd', []);
      await expect.poll(async () => [half, full].includes(await heightOf(page))).toBe(true);
    });

    test('si falla la foto vecina no deja un «Reintentar» enfocable escondido', async ({ page }) => {
      await mock(page);
      await page.route(`**/media/${id(2)}/**`, (route) => route.fulfill({ status: 500 }));
      await page.goto(`/t/islandia-2026?stop=${first?.slug}`);
      await expect(card(page)).toBeVisible({ timeout: 30_000 });
      await card(page).tap();
      const strip = page.locator('[data-hero-strip]');
      await expect(strip.getByText('No se ha podido cargar la foto')).toHaveCount(1);
      await expect(strip.locator('button', { hasText: 'Reintentar' })).toHaveCount(0);
      // Al llegar a ella, sí.
      await strip.evaluate((element) => element.scrollTo({ left: element.clientWidth }));
      await expect(sheet(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
    });

    test('la foto se desliza sin mover la hoja, y al tocarla abre esa', async ({ page }) => {
      const { cdp, requests, half, full } = await openSheet(page);
      const counter = (n: number) => sheet(page).getByText(`${n} / 4`);
      const large = () => [...new Set(requests.filter((path) => !path.endsWith('/thumb')).map((path) => path.split('/')[2]))].sort();
      await expect.poll(large).toEqual([id(1), id(2)]);
      await page.screenshot({ path: `e2e/screenshots/13.5/hoja-fotos-${width}-movil.png` });

      // Un deslizamiento normal (1 px/ms): con un latigazo, Chrome con la máquina cargada salta a veces dos fotos.
      await swipe(cdp, await centerOf(await shownHero(page)), -200, 6, { step: 0.04 });
      await expect(counter(2)).toBeVisible();
      await expectHeight(page, half);
      await expect(sheet(page).getByText('Pie 1')).toHaveCount(0);
      await expect.poll(large).toEqual([id(1), id(2), id(3)]);

      await tap(cdp, await shownHero(page));
      await expect(viewer(page).getByText('Foto 2 de 4')).toBeVisible();
      await expect(page.locator('[data-flying]')).toHaveCount(0);
      // La que se deja en grande es la que queda en la hoja.
      await viewer(page).getByRole('button', { name: 'Foto siguiente' }).press('Enter');
      await expect(viewer(page).getByText('Foto 3 de 4')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(counter(3)).toBeVisible();
      await expect(hero(page)).toBeInViewport({ ratio: 0.5 });

      await swipe(cdp, await centerOf(await shownHero(page)), 200, -6, { step: 0.04 });
      await expect(counter(2)).toBeVisible();

      // Hacia arriba sobre la foto, la hoja; la foto no cambia.
      await swipe(cdp, await centerOf(await shownHero(page)), 5, -100);
      await expectHeight(page, full);
      await expect(counter(2)).toBeVisible();
    });

    test('la ficha del viaje: su cabecera la sube y el contenido también la arrastra', async ({ page }) => {
      await mock(page);
      await page.goto('/t/islandia-2026');
      const grabber = (name: string) => page.getByRole('button', { name: `${name} la ficha del viaje` });
      await expect(grabber('Ampliar')).toBeVisible({ timeout: 30_000 });
      const cdp = await page.context().newCDPSession(page);
      const half = Math.min(484, height - 304);
      const full = height - 56;
      const body = page.locator('#trip-sheet-content');
      await expectHeight(page, half);

      await swipe(cdp, await centerOf(body, 120), 0, -80);
      await expectHeight(page, full);
      await swipe(cdp, await centerOf(body, 120), 0, 80);
      await expectHeight(page, half);

      await swipe(cdp, await centerOf(body, 60), 0, 80);
      await expectHeight(page, 100);
      // Abajo del todo de la cabecera, lejos del asa.
      const box = await sheet(page).boundingBox();
      if (box === null) throw new Error('sin hoja');
      await touch(cdp, 'touchStart', [{ x: box.x + 20, y: box.y + 90 }]);
      await touch(cdp, 'touchEnd', []);
      await expectHeight(page, half);
    });

    test('en el pie corto de la foto en grande el dedo no llega a la página y el foco no se pierde', async ({ page }) => {
      const { cdp } = await openSheet(page);
      await tap(cdp, await shownHero(page));
      await expect(page.locator('[data-flying]')).toHaveCount(0);
      await page.evaluate(() =>
        window.addEventListener('touchmove', (event) => ((window as unknown as { cancelled: boolean }).cancelled = event.defaultPrevented)),
      );
      const caption = viewer(page).locator('[data-scroll]');
      await swipe(cdp, await centerOf(caption), 0, 120);
      expect(await page.evaluate(() => (window as unknown as { cancelled: boolean }).cancelled)).toBe(true);
      await tap(cdp, viewer(page).getByRole('button', { name: 'Cerrar las fotos' }));
      await expect(viewer(page)).toHaveCount(0);

      await tap(cdp, await shownHero(page));
      await caption.focus();
      // Sin pie en la siguiente, el foco va a cerrar; con pie, se queda en él.
      await page.keyboard.press('ArrowRight');
      await expect(viewer(page).getByRole('button', { name: 'Cerrar las fotos' })).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await caption.focus();
      await page.keyboard.press('ArrowRight');
      await expect(viewer(page).getByText('Pie 4')).toBeFocused();
    });
  });
}

test('«Cómo llegar» abre Google Maps en la parada, en otra pestaña y sin pedir nada a Google', async ({ page, isMobile }) => {
  const google: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname.endsWith('google.com')) google.push(request.url());
  });
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await mock(page);
  await page.goto(`/t/islandia-2026?stop=${first?.slug}`);
  if (isMobile) {
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    await card(page).tap();
  }
  const link = page.getByRole('link', { name: `Cómo llegar a ${first.name} (abre Google Maps en otra pestaña)` });
  await expect(link).toHaveAttribute('href', `https://www.google.com/maps/dir/?api=1&destination=${first.coords[1]},${first.coords[0]}`, { timeout: 30_000 });
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await link.scrollIntoViewIfNeeded();
  await expect(link).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `e2e/screenshots/13.5/${isMobile ? 'hoja-movil' : 'panel-escritorio'}.png` });
  expect(google).toEqual([]);
});

test('en apaisado, arrastrar desde un botón de la ficha compacta suelta la hoja encajada', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Gestos táctiles.');
  await page.setViewportSize({ width: 667, height: 375 });
  await mock(page);
  await page.goto('/t/islandia-2026');
  const action = page.getByRole('button', { name: 'Empezar el viaje' });
  await expect(action).toBeVisible({ timeout: 30_000 });
  await expectHeight(page, 92);
  const cdp = await page.context().newCDPSession(page);
  // Por el borde de abajo del botón: al soltar, el dedo queda fuera de la cabecera.
  const low = async () => {
    const box = await action.boundingBox();
    if (box === null) throw new Error('no se ve');
    return { x: box.x + box.width / 2, y: box.y + box.height - 2 };
  };
  await swipe(cdp, await low(), 0, -60, { slow: true });
  await expectHeight(page, 92);
  await expect(page.locator('[data-viewer]')).not.toHaveAttribute('data-dragging');
  // Más arriba del tope de la hoja: el dedo acaba sobre el mapa.
  const from = await low();
  await swipe(cdp, from, 0, 10 - from.y);
  await expect(page.locator('[data-viewer]')).not.toHaveAttribute('data-dragging');
  await expectHeight(page, 375 - 56);
  // El arrastre no ha pulsado el botón.
  await expect(action).toBeVisible();
});
