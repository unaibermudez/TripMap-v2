import { test, expect, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** La miniatura al instante, el error de carga y la precarga de la vecina. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const large = (n: number) => `/media/${id(n)}/large`;
const thumb = (n: number) => `/media/${id(n)}/thumb`;

/** Islandia con tres paradas seguidas de fotos subidas: 1 | 2 y 3 | 4. */
const trip = structuredClone(islandiaTripView);
const stops = trip.itinerary.chapters.flatMap((chapter) => chapter.stops);
for (const stop of stops) stop.photos = [];
[[1], [2, 3], [4]].forEach((numbers, i) => {
  const stop = stops[i];
  if (stop === undefined) throw new Error('Faltan paradas');
  stop.photos = numbers.map((n) => ({ src: large(n), caption: `Pie ${n}`, date: null, focus: null, width: 4, height: 3 }));
});
const [first, second] = stops;

interface Media {
  /** Todas las fotos pedidas, en orden. */
  requests: string[];
  /** Las grandes pedidas, en orden. */
  larges: string[];
  /** Retiene una grande hasta llamar a lo que devuelve. */
  hold: (n: number) => () => void;
  /** Las peticiones de esta grande fallan hasta llamar a lo que devuelve. */
  fail: (n: number, variant?: 'large' | 'thumb') => () => void;
}

/** `broken`: grandes que fallan desde antes de cargar la página. */
async function open(page: Page, stop: string, view = trip, broken: number[] = []): Promise<Media> {
  const held = new Map<string, Promise<void>>();
  const failing = new Set<string>(broken.map(large));
  const media: Media = {
    requests: [],
    larges: [],
    hold: (n) => {
      let release = () => {};
      held.set(large(n), new Promise<void>((resolve) => (release = resolve)));
      return release;
    },
    fail: (n, variant = 'large') => {
      const path = variant === 'large' ? large(n) : thumb(n);
      failing.add(path);
      return () => void failing.delete(path);
    },
  };
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: view });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  await page.route('**/media/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    media.requests.push(path);
    if (path.endsWith('/large')) {
      media.larges.push(path);
      await held.get(path);
    }
    if (failing.has(path)) return route.fulfill({ status: 500, body: '' });
    return route.fulfill({ contentType: 'image/png', body: PNG });
  });
  await page.goto(`/t/islandia-2026?stop=${stop}`);
  return media;
}

async function openStop(page: Page, isMobile: boolean, stop = first?.slug ?? '') {
  const media = await open(page, stop);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });
  return media;
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'Detalle de la parada' });
const hero = (page: Page) => panel(page).locator('figure');
/** En escritorio, con las miniaturas; en móvil, con las flechas del teclado. */
async function goToPhoto(page: Page, isMobile: boolean, n: number) {
  if (isMobile) await page.keyboard.press(n === 1 ? 'ArrowLeft' : 'ArrowRight');
  else await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Foto ${n}`) }).click();
}
const nextStop = (page: Page) => panel(page).getByRole('button', { name: `Siguiente parada: ${second?.name}` });
const opacity = (page: Page, src: string) =>
  hero(page).locator(`img[src="${src}"]`).evaluate((img) => getComputedStyle(img).opacity);

test('la miniatura se ve mientras llega la grande, y nunca la foto anterior', async ({ page, isMobile }) => {
  const media = await open(page, first?.slug ?? '');
  const release = media.hold(1);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });

  await expect(hero(page).locator(`img[src="${thumb(1)}"]`)).toBeVisible({ timeout: 30_000 });
  expect(await opacity(page, large(1))).toBe('0');
  release();
  await expect.poll(() => opacity(page, large(1))).toBe('1');

  const releaseNext = media.hold(2);
  await nextStop(page).click();
  await expect(panel(page).getByText('Pie 2')).toBeVisible();
  await expect(hero(page).locator(`img[src="${large(1)}"], img[src="${thumb(1)}"]`)).toHaveCount(0);
  await expect(hero(page).locator(`img[src="${thumb(2)}"]`)).toBeVisible();
  releaseNext();
  await expect.poll(() => opacity(page, large(2))).toBe('1');
});

test('sin movimiento reducido hay fundido de 150 ms y con él no', async ({ page, isMobile }) => {
  await openStop(page, isMobile);
  const photo = hero(page).locator(`img[src="${large(1)}"]`);
  await expect(photo).toHaveCSS('transition-duration', '0.15s', { timeout: 30_000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(photo).toHaveCSS('transition-property', 'none');
});

test('si la grande falla se dice y «Reintentar» la trae', async ({ page, isMobile }) => {
  const media = await open(page, first?.slug ?? '');
  const restore = media.fail(1);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });

  await expect(panel(page).getByText('No se ha podido cargar la foto')).toBeVisible({ timeout: 30_000 });
  await expect(panel(page).getByText('Pie 1')).toBeVisible();
  restore();
  await panel(page).getByRole('button', { name: 'Reintentar' }).click();
  await expect.poll(() => opacity(page, large(1))).toBe('1');
  await expect(panel(page).getByText('No se ha podido cargar la foto')).toHaveCount(0);
});

test('en la galería el error no quita el contador ni el paso de fotos', async ({ page, isMobile }) => {
  // La 3 es la vecina de la 2 y se precarga sola: si el fallo llega después de
  // abrir, puede estar ya cargada y la galería no tiene error que enseñar.
  await open(page, second?.slug ?? '', trip, [3]);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });
  await panel(page).getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click({ timeout: 30_000 });
  const gallery = page.getByRole('dialog');
  await goToPhoto(page, isMobile, 2);
  await expect(gallery.getByText('No se ha podido cargar la foto')).toBeVisible();
  await expect(gallery.getByText('Foto 2 de 2')).toBeVisible();
  await goToPhoto(page, isMobile, 1);
  await expect(gallery.getByText('No se ha podido cargar la foto')).toHaveCount(0);
  await expect(gallery.getByText('Pie 2')).toBeVisible();
});

test('la siguiente se pide cuando la actual ha terminado, y solo ella', async ({ page, isMobile }) => {
  const media = await open(page, first?.slug ?? '');
  const release = media.hold(1);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });

  await expect.poll(() => media.larges, { timeout: 30_000 }).toEqual([large(1)]);
  await page.waitForTimeout(500);
  expect(media.larges).toEqual([large(1)]);
  release();
  await expect.poll(() => media.larges).toEqual([large(1), large(2)]);
  await page.waitForTimeout(500);
  expect(media.larges).toEqual([large(1), large(2)]);
});

test('«Reintentar» vuelve a pedir también la miniatura', async ({ page, isMobile }) => {
  const media = await open(page, first?.slug ?? '');
  const restore = [media.fail(1), media.fail(1, 'thumb')];
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });
  const thumbWidth = () => hero(page).locator(`img[src="${thumb(1)}"]`).evaluate((img: HTMLImageElement) => img.naturalWidth);

  await expect(panel(page).getByText('No se ha podido cargar la foto')).toBeVisible({ timeout: 30_000 });
  expect(await thumbWidth()).toBe(0);
  restore.forEach((done) => done());
  await panel(page).getByRole('button', { name: 'Reintentar' }).click();
  await expect.poll(thumbWidth).toBe(1);
});

test('«Reintentar» con el teclado deja el foco en la foto, sin abrir la galería ni tragarse las flechas', async ({ page, isMobile }) => {
  const media = await open(page, first?.slug ?? '');
  const restore = media.fail(1);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });
  const retry = panel(page).getByRole('button', { name: 'Reintentar' });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(hero(page).getByRole('status')).toHaveText('No se ha podido cargar la foto');
  await retry.focus();
  const top = () => hero(page).evaluate((figure) => figure.getBoundingClientRect().top);
  const before = await top();

  restore();
  await page.keyboard.press('Enter');
  await expect(hero(page).locator('[data-photo-box]')).toBeFocused();
  await expect.poll(() => opacity(page, large(1))).toBe('1');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await top()).toBe(before);
  await page.keyboard.press('ArrowRight');
  await expect(panel(page).getByText('Pie 2')).toBeVisible();
});

test('en la galería «Reintentar» deja el foco en la foto y las flechas siguen pasando', async ({ page, isMobile }) => {
  const media = await open(page, second?.slug ?? '');
  const restore = media.fail(2);
  if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });
  await panel(page).getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click({ timeout: 30_000 });
  const gallery = page.getByRole('dialog');
  const retry = gallery.getByRole('button', { name: 'Reintentar' });
  await retry.focus();

  restore();
  await page.keyboard.press('Enter');
  await expect(gallery.locator('[data-photo-box]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(gallery.getByText('Foto 2 de 2')).toBeVisible();
});

test('en 3g, que es como Chrome llama a una 4G lenta, sí se precarga', async ({ page, isMobile }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { effectiveType: '3g' } }));
  const media = await openStop(page, isMobile);
  await expect.poll(() => media.larges, { timeout: 30_000 }).toEqual([large(1), large(2)]);
});

for (const [name, connection] of [['ahorro de datos', { saveData: true }], ['2g', { effectiveType: '2g' }]] as const) {
  test(`con ${name} no se precarga`, async ({ page, isMobile }) => {
    await page.addInitScript((value) => Object.defineProperty(navigator, 'connection', { value }), connection);
    const media = await openStop(page, isMobile);
    await expect.poll(() => opacity(page, large(1)), { timeout: 30_000 }).toBe('1');
    await page.waitForTimeout(500);
    expect(media.larges).toEqual([large(1)]);
  });
}

/** Las mismas fotos con el tamaño de una subida de verdad, para que haya intermedias. */
const bigTrip = structuredClone(trip);
for (const stop of bigTrip.itinerary.chapters.flatMap((chapter) => chapter.stops)) {
  stop.photos = stop.photos.map((photo) => ({ ...photo, width: 2048, height: 1536 }));
}
const variant = (n: number, name: string) => `/media/${id(n)}/${name}`;
const full = (media: Media, n: number) => media.requests.filter((path) => path.startsWith(`/media/${id(n)}/`) && !path.endsWith('/thumb'));

// En escritorio la foto ocupa los 408 px del panel: 816 y 1224 físicos.
for (const [density, mobileVariant, desktopVariant] of [[2, 'w800', 'w1200'], [3, 'w1200', 'large']] as const) {
  test.describe(`con densidad ${density}`, () => {
    test.use({ deviceScaleFactor: density });

    test('pide la variante del hueco, y la precarga es la misma que luego pinta', async ({ page, isMobile }) => {
      const expected = isMobile ? mobileVariant : desktopVariant;
      // La API simulada apaga la caché HTTP y la precarga solo queda en la de memoria, que la suelta
      // si se recoge la imagen (con la CPU cargada, antes del clic). En producción la guarda la HTTP.
      await page.addInitScript(() => {
        const Native = window.Image;
        const kept: HTMLImageElement[] = [];
        window.Image = function () {
          const image = new Native();
          kept.push(image);
          return image;
        } as unknown as typeof Image;
      });
      const media = await open(page, first?.slug ?? '', bigTrip);
      if (isMobile) await page.getByRole('button', { name: /^Abrir el relato de / }).click({ timeout: 30_000 });

      await expect.poll(() => full(media, 2), { timeout: 30_000 }).toEqual([variant(2, expected)]);
      expect(full(media, 1)).toEqual([variant(1, expected)]);
      await nextStop(page).click();
      const photo = hero(page).locator('[data-photo-box] img[srcset]');
      const painted = () => photo.evaluate((img: HTMLImageElement) => img.complete && new URL(img.currentSrc).pathname);
      await expect.poll(painted, { timeout: 30_000 }).toBe(variant(2, expected));
      await page.waitForTimeout(500);
      expect(full(media, 2)).toEqual([variant(2, expected)]);
    });
  });
}

test.describe('galería de escritorio con densidad 2', () => {
  test.use({ deviceScaleFactor: 2 });

  test('en la galería de escritorio se pide la grande cuando el hueco lo pide', async ({ page, isMobile }) => {
    test.skip(isMobile, 'En móvil la galería usa la de la hoja.');
    await page.setViewportSize({ width: 1440, height: 900 });
    const media = await open(page, second?.slug ?? '', bigTrip);
    await expect.poll(() => media.requests, { timeout: 30_000 }).toContain(variant(2, 'w1200'));
    await panel(page).getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click();
    const gallery = page.getByRole('dialog');
    await expect
      .poll(() => gallery.locator('img[srcset]').evaluate((img: HTMLImageElement) => img.currentSrc))
      .toMatch(/\/large$/);
  });
});

test('con ahorro de datos, la tarjeta crecida no pide más que la miniatura', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'La tarjeta solo crece en móvil.');
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  const media = await open(page, first?.slug ?? '');
  const card = page.getByRole('navigation', { name: 'Paradas del viaje' }).locator('[aria-current="true"]');
  await expect(card).not.toHaveCSS('height', '136px', { timeout: 30_000 });
  await expect(card.locator('img')).toHaveAttribute('src', thumb(1));
  await page.keyboard.press('ArrowRight');
  await expect(card.locator(`img[src="${thumb(2)}"]`)).toBeVisible();
  await expect(card).not.toHaveCSS('height', '136px');
  await page.waitForLoadState('networkidle');
  expect(media.requests.filter((path) => !path.endsWith('/thumb'))).toEqual([]);
});
