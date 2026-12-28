import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** La foto en grande en móvil, con dedos de verdad (CDP) sobre la API simulada. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Tres fotos en la primera parada, ninguna en la segunda y una en la tercera. */
const trip = structuredClone(islandiaTripView);
const stops = trip.itinerary.chapters.flatMap((chapter) => chapter.stops);
for (const stop of stops) stop.photos = [];
[[1, 2, 3], [], [4]].forEach((numbers, i) => {
  const stop = stops[i];
  if (stop === undefined) throw new Error('Faltan paradas');
  stop.photos = numbers.map((n) => ({ src: `/media/${id(n)}/large`, caption: `Pie ${n}. Foto: autora, CC BY 4.0`, date: null, focus: null, width: 2048, height: 1365 }));
});
const [first, , third] = stops;

interface Point {
  x: number;
  y: number;
}

async function openStop(page: Page, view = trip): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: view });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  await page.route('**/media/**', (route) => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/png', body: PNG });
  });
  await page.goto(`/t/islandia-2026?stop=${first?.slug}`);
  const card = page.getByRole('button', { name: /^Abrir el relato de / });
  const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
  await expect(card.or(panel).first()).toBeVisible({ timeout: 30_000 });
  if (await card.isVisible()) await card.click();
  return requests;
}

const viewer = (page: Page) => page.getByRole('dialog');
const hero = (page: Page) => page.getByRole('button', { name: 'Ver las fotos a pantalla completa' });
const counter = (page: Page, n: number, total = 3) => viewer(page).getByText(`Foto ${n} de ${total}`);
const closeButton = (page: Page) => viewer(page).getByRole('button', { name: 'Cerrar las fotos' });
const layers = (page: Page) => page.evaluate(() => ((window.history.state as { layers?: string[] } | null)?.layers ?? []).join());

/** La escala y el desplazamiento de la foto actual, y lo que mueve el arrastre. */
const photoState = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('dialog [data-current]');
    const track = box?.parentElement?.parentElement;
    if (!box || !track) throw new Error('sin foto');
    const matrix = new DOMMatrix(getComputedStyle(box).transform);
    return { scale: matrix.a, x: matrix.e, dragged: box.style.translate + box.style.scale, track: track.style.transform };
  });
const scale = async (page: Page) => (await photoState(page)).scale;
const atRest = async (page: Page) => expect.poll(() => photoState(page)).toMatchObject({ scale: 1, dragged: '', track: '' });

const middle = (page: Page): Point => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  return { x: width / 2, y: height / 2 };
};
const move = (from: Point, dx: number, dy: number): Point => ({ x: from.x + dx, y: from.y + dy });

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((point, i) => ({ ...point, id: i })) });

/** Arrastra con un dedo y, salvo que se pida dejarlo puesto, suelta. */
async function swipe(cdp: CDPSession, from: Point, dx: number, dy: number, { hold = false, pause = 0 } = {}) {
  await touch(cdp, 'touchStart', [from]);
  for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', [move(from, (dx * i) / 6, (dy * i) / 6)]);
  // Parado antes de soltar: sin velocidad.
  if (pause > 0) {
    await new Promise((resolve) => setTimeout(resolve, pause));
    await touch(cdp, 'touchMove', [move(from, dx, dy)]);
  }
  if (!hold) await touch(cdp, 'touchEnd', []);
}

async function pinch(cdp: CDPSession, center: Point, from: number, to: number) {
  const fingers = (gap: number) => [move(center, -gap / 2, 0), move(center, gap / 2, 0)];
  await touch(cdp, 'touchStart', fingers(from));
  for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', fingers(from + ((to - from) * i) / 6));
  await touch(cdp, 'touchEnd', []);
}

async function tap(cdp: CDPSession, at: Point) {
  await touch(cdp, 'touchStart', [at]);
  await touch(cdp, 'touchEnd', []);
}

async function start(page: Page) {
  const requests = await openStop(page);
  await hero(page).tap();
  await expect(counter(page, 1)).toBeVisible();
  // La foto termina de llegar desde la hoja.
  await expect(page.locator('[data-flying]')).toHaveCount(0);
  return { requests, cdp: await page.context().newCDPSession(page) };
}

/** Con la hora puesta, para que no dependa de lo que tarde CDP entre un envío y otro. */
async function doubleTap(cdp: CDPSession, at: Point) {
  const now = Date.now() / 1000;
  for (const [i, type] of (['touchStart', 'touchEnd', 'touchStart', 'touchEnd'] as const).entries()) {
    const touchPoints = type === 'touchStart' ? [{ ...at, id: 0 }] : [];
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: now + i * 0.03 });
  }
}

test.beforeEach(({ isMobile }) => {
  test.skip(!isMobile, 'Gestos táctiles.');
});

for (const [width, height] of [[390, 844], [360, 640], [844, 390]] as const) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: 1 });

    test('a sangre, con pie, créditos y puntos salvo apaisado', async ({ page }) => {
      await start(page);
      const box = await viewer(page).locator('[data-current]').boundingBox();
      expect(Math.max((box?.width ?? 0) / width, (box?.height ?? 0) / height)).toBeCloseTo(1, 2);
      await expect(viewer(page).getByText('Pie 1. Foto: autora, CC BY 4.0')).toBeInViewport({ ratio: 1 });
      await expect(viewer(page).getByRole('link', { name: 'Créditos' })).toHaveAttribute('href', '/creditos');
      await expect(viewer(page).locator('[data-dots]')).toBeVisible({ visible: width < height });
      await expect(closeButton(page)).toBeFocused();
      for (const control of [closeButton(page), viewer(page).getByRole('link', { name: 'Créditos' })]) {
        expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    });

    test('deslizar pasa de foto, y un arrastre corto o hacia el vacío no', async ({ page }) => {
      const { cdp } = await start(page);
      const at = middle(page);
      await swipe(cdp, at, 120, 0);
      await atRest(page);
      await expect(counter(page, 1)).toBeVisible();
      await swipe(cdp, at, -60, 0, { pause: 150 });
      await atRest(page);
      await expect(counter(page, 1)).toBeVisible();
      await swipe(cdp, at, -width * 0.45, 0);
      await expect(counter(page, 2)).toBeVisible();
      await swipe(cdp, at, width * 0.45, 0);
      await expect(counter(page, 1)).toBeVisible();
    });

    test('el pellizco amplía hasta 4x la foto y nunca la página, y se desplaza ampliada', async ({ page }) => {
      const { cdp, requests } = await start(page);
      const at = middle(page);
      expect(requests.filter((path) => path === `/media/${id(1)}/large`)).toEqual([]);

      await pinch(cdp, at, 40, 320);
      await expect.poll(() => scale(page)).toBe(4);
      expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
      await expect(closeButton(page).locator('..')).toHaveCSS('opacity', '0');
      await expect.poll(() => requests).toContain(`/media/${id(1)}/large`);

      const before = (await photoState(page)).x;
      await swipe(cdp, at, -80, 0);
      expect((await photoState(page)).x).toBeLessThan(before - 40);
      // Ampliada no se pasa de foto, ni se sale de sus bordes.
      for (let i = 0; i < 6; i++) await swipe(cdp, at, -width * 0.45, 0);
      await expect(counter(page, 1)).toBeVisible();
      const box = await viewer(page).locator('[data-current]').boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeGreaterThanOrEqual(width - 1);

      await pinch(cdp, at, 300, 30);
      await atRest(page);
      await expect(closeButton(page).locator('..')).toHaveCSS('opacity', '1');
    });

    test('doble toque amplía y vuelve; un toque esconde los controles y otro los trae', async ({ page }) => {
      const { cdp } = await start(page);
      const at = middle(page);
      await doubleTap(cdp, at);
      await expect.poll(() => scale(page)).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(350);
      await doubleTap(cdp, at);
      await atRest(page);

      const bar = closeButton(page).locator('..');
      await page.waitForTimeout(350);
      await tap(cdp, at);
      await expect(bar).toHaveCSS('opacity', '0');
      // Sin temporizador que los traiga ni los quite.
      await page.waitForTimeout(600);
      await expect(bar).toHaveCSS('opacity', '0');
      await tap(cdp, at);
      await expect(bar).toHaveCSS('opacity', '1');
    });

    test('arrastrar abajo cierra y deja la hoja; poco, no', async ({ page }) => {
      const { cdp } = await start(page);
      const at = middle(page);
      await swipe(cdp, at, 0, 60, { pause: 150 });
      await atRest(page);
      await expect(viewer(page)).toBeVisible();
      await swipe(cdp, at, 0, 160);
      await expect(viewer(page)).toHaveCount(0);
      await expect(hero(page)).toBeFocused();
      await expect.poll(() => layers(page)).not.toContain('gallery');
    });

    test('un gesto cortado, o un segundo dedo que entra y sale, no atascan la foto', async ({ page }) => {
      const { cdp } = await start(page);
      const at = middle(page);
      for (const [dx, dy] of [[-150, 0], [0, 150]] as const) {
        await swipe(cdp, at, dx, dy, { hold: true });
        await touch(cdp, 'touchCancel', []);
        await atRest(page);
        await expect(counter(page, 1)).toBeVisible();
      }

      // Entra un segundo dedo a mitad de un arrastre y se va; el primero sigue y suelta.
      const low = move(at, 0, 100);
      const other = move(at, 80, 0);
      await swipe(cdp, low, 0, 50, { hold: true });
      await touch(cdp, 'touchStart', [move(low, 0, 50), other]);
      await touch(cdp, 'touchEnd', [move(low, 0, 50)]);
      await touch(cdp, 'touchMove', [move(low, 0, 60)]);
      await touch(cdp, 'touchEnd', []);
      await atRest(page);
      await expect(viewer(page)).toBeVisible();

      await swipe(cdp, at, -width * 0.45, 0);
      await expect(counter(page, 2)).toBeVisible();

      // Cerrar con el dedo puesto, y la siguiente vez se abre entera.
      await swipe(cdp, at, 0, 80, { hold: true });
      await page.goBack();
      await expect(viewer(page)).toHaveCount(0);
      await touch(cdp, 'touchEnd', []);
      await hero(page).tap();
      await atRest(page);
      await swipe(cdp, at, -width * 0.45, 0);
      await expect(counter(page, 3)).toBeVisible();
    });

    test('«Siguiente» salta a la parada con fotos, y «atrás» solo cierra la foto', async ({ page }) => {
      const { cdp } = await start(page);
      const at = middle(page);
      const before = await layers(page);
      const length = await page.evaluate(() => window.history.length);
      for (const n of [2, 3]) {
        await swipe(cdp, at, -width * 0.45, 0);
        await expect(counter(page, n)).toBeVisible();
      }
      // Deslizar no cambia de parada.
      await swipe(cdp, at, -width * 0.45, 0);
      await atRest(page);
      await expect(counter(page, 3)).toBeVisible();

      await viewer(page).getByRole('button', { name: `Siguiente: ${third?.name}` }).tap();
      await expect(counter(page, 1, 1)).toBeVisible();
      await expect(viewer(page).getByRole('heading', { name: third?.name })).toBeVisible();
      await expect(closeButton(page)).toBeFocused();
      await expect(viewer(page).getByRole('button', { name: /^Última parada/ })).toBeVisible();
      expect(await page.evaluate(() => window.history.length)).toBe(length);
      expect(await layers(page)).toBe(before);

      await page.goBack();
      await expect(viewer(page)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`stop=${third?.slug}$`));
      await expect(page.getByRole('complementary', { name: 'Detalle de la parada' }).getByText('Pie 4')).toBeVisible();
      await expect(hero(page)).toBeFocused();
    });
  });
}

test.describe('giro y transición', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

  test('girar conserva la foto y vuelve a encajarla', async ({ page }) => {
    const { cdp } = await start(page);
    await swipe(cdp, middle(page), -180, 0);
    await expect(counter(page, 2)).toBeVisible();
    await pinch(cdp, middle(page), 60, 200);
    await expect.poll(() => scale(page)).toBeGreaterThan(2);

    await page.setViewportSize({ width: 844, height: 390 });
    await atRest(page);
    await expect(counter(page, 2)).toBeVisible();
    await expect(closeButton(page)).toBeVisible();
    await swipe(cdp, middle(page), -400, 0);
    await expect(counter(page, 3)).toBeVisible();
  });

  test('la foto vuela desde la hoja y de vuelta, salvo con movimiento reducido', async ({ page }) => {
    await openStop(page);
    await page.evaluate(() => {
      new MutationObserver((records) => {
        for (const node of records.flatMap((record) => [...record.addedNodes])) {
          if (node instanceof HTMLElement && 'flying' in node.dataset) {
            document.body.dataset.flights = String(Number(document.body.dataset.flights ?? 0) + 1);
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    const flights = () => page.evaluate(() => Number(document.body.dataset.flights ?? 0));

    await hero(page).tap();
    await closeButton(page).tap();
    await expect.poll(flights).toBe(2);
    await expect(page.locator('[data-flying]')).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await hero(page).tap();
    await closeButton(page).tap();
    await expect(viewer(page)).toHaveCount(0);
    expect(await flights()).toBe(2);
  });

  test('con teclado: flechas, botones y Esc, sin tocar la URL', async ({ page }) => {
    await openStop(page);
    const url = page.url();
    await hero(page).press('Enter');
    await page.keyboard.press('ArrowRight');
    await expect(counter(page, 2)).toBeVisible();
    await viewer(page).getByRole('button', { name: 'Foto siguiente' }).press('Enter');
    await expect(counter(page, 3)).toBeVisible();
    await expect(viewer(page).getByRole('button', { name: 'Foto siguiente' })).toHaveAttribute('aria-disabled', 'true');
    await viewer(page).getByRole('button', { name: 'Foto anterior' }).press('Enter');
    await expect(counter(page, 2)).toBeVisible();
    await expect(page.locator('.maplibregl-ctrl-attrib')).toBeHidden();
    expect(page.url()).toBe(url);
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toHaveCount(0);
    await expect(hero(page)).toBeFocused();
    expect(page.url()).toBe(url);
  });

  for (const [name, key, to] of [['teclado', 'ArrowLeft', 1], ['botón', 'Foto siguiente', 3]] as const) {
    test(`pasar de foto ampliada con ${name} no deja la anterior ampliada encima`, async ({ page }) => {
      const { cdp, requests } = await start(page);
      await page.keyboard.press('ArrowRight');
      await expect(counter(page, 2)).toBeVisible();
      await doubleTap(cdp, middle(page));
      await expect.poll(() => scale(page)).toBeGreaterThanOrEqual(2);

      if (name === 'teclado') await page.keyboard.press(key);
      else await viewer(page).getByRole('button', { name: key }).press('Enter');
      await expect(counter(page, to)).toBeVisible();
      await atRest(page);
      const transforms = () => viewer(page).locator('[data-slide]').evaluateAll((boxes) => boxes.map((box) => getComputedStyle(box).transform));
      await expect.poll(async () => new Set(await transforms())).toEqual(new Set(['none']));
      await expect(closeButton(page).locator('..')).toHaveCSS('opacity', '1');
      // La que llega no se ha ampliado: no pide la grande.
      await page.waitForTimeout(500);
      expect(requests).not.toContain(`/media/${id(to)}/large`);
    });
  }

  test('al cerrar, la foto sale de donde está: arrastrada o ampliada', async ({ page }) => {
    const { cdp } = await start(page);
    await page.evaluate(() => {
      new MutationObserver((records) => {
        for (const node of records.flatMap((record) => [...record.addedNodes])) {
          if (!(node instanceof HTMLElement && 'flying' in node.dataset && node.parentElement === document.body)) continue;
          const [from] = (node.getAnimations()[0]?.effect as KeyframeEffect).getKeyframes();
          document.body.dataset.from = JSON.stringify([parseFloat(String(from?.top)), parseFloat(String(from?.width))]);
        }
      }).observe(document.body, { childList: true });
    });
    const from = async () => JSON.parse((await page.evaluate(() => document.body.dataset.from)) ?? '[0, 0]') as [number, number];
    const centred = await viewer(page).locator('[data-current]').boundingBox();

    await swipe(cdp, middle(page), 0, 200);
    await expect(viewer(page)).toHaveCount(0);
    await expect.poll(async () => (await from())[0]).toBeGreaterThan((centred?.y ?? 0) + 100);

    await hero(page).tap();
    await expect(page.locator('[data-flying]')).toHaveCount(0);
    await doubleTap(cdp, middle(page));
    await expect.poll(() => scale(page)).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await from())[1]).toBeGreaterThan((centred?.width ?? 0) * 1.9);
  });

  test('un pie muy largo tiene tope y se desplaza con el dedo', async ({ page }) => {
    const long = structuredClone(trip);
    const [photo] = long.itinerary.chapters[0]?.stops[0]?.photos ?? [];
    if (photo === undefined) throw new Error('sin foto');
    photo.caption = 'Un pie que no se acaba nunca. '.repeat(80);
    await openStop(page, long);
    await hero(page).tap();
    await expect(page.locator('[data-flying]')).toHaveCount(0);
    const caption = viewer(page).locator('[data-scroll]');
    const box = await caption.boundingBox();
    if (box === null) throw new Error('sin pie');
    expect(box.height).toBeLessThanOrEqual(844 * 0.3 + 1);
    await expect(closeButton(page)).toBeInViewport({ ratio: 1 });

    const cdp = await page.context().newCDPSession(page);
    await swipe(cdp, { x: box.x + box.width / 2, y: box.y + box.height - 10 }, 0, -150);
    await expect.poll(() => caption.evaluate((element) => element.scrollTop)).toBeGreaterThan(20);
    await atRest(page);
  });

  test('deslizar sobre la foto de la hoja no la abre', async ({ page }) => {
    await openStop(page);
    await expect(hero(page)).toBeVisible();
    await expect(hero(page).locator('svg')).toHaveCount(0);
    const box = await hero(page).boundingBox();
    if (box === null) throw new Error('sin foto');
    const cdp = await page.context().newCDPSession(page);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await swipe(cdp, at, 0, -120);
    await swipe(cdp, at, -120, 0);
    await page.waitForTimeout(400);
    await expect(viewer(page)).toHaveCount(0);
  });
});
