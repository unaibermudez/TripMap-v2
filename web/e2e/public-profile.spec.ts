import { test as base, expect, type Page, type Route } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

const LONG_NAME = 'Maximiliana Fernández de Córdoba y Villavicencio'.padEnd(50, 'o');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const card = (slug: string, title: string, point: number[] | null = [-19, 64]) => ({
  id: slug, slug, title, description: null, idea: false, startDate: '2026-04-29', days: 11, stops: 30,
  coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null,
  authorUsername: 'ana', authorDisplayName: 'Ana Viajera', point,
});

const TRIPS = [card('islandia-2026', 'Islandia 2026'), card('japon', 'Japón', [138, 36]), card('peru', 'Perú', [-72, -13])];

interface Options {
  trips?: ReturnType<typeof card>[];
  highlights?: ReturnType<typeof card>[];
  name?: string;
  signedIn?: boolean;
  status?: number;
  /** Retiene la respuesta de la sesión o la del perfil de «beto». */
  session?: Promise<void>;
  other?: Promise<void>;
}

async function mockApi(page: Page, options: Options = {}) {
  const { trips = TRIPS, highlights = [], signedIn = false } = options;
  const server = { pages: [] as number[], status: options.status ?? 200, name: options.name ?? 'Ana Viajera' };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body) });
  const image = { status: 200, contentType: 'image/png', body: PNG };
  await page.route('**/services.arcgisonline.com/**', (route) => route.fulfill(image));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return json(route, 200, { google: false, registration: true });
    if (path === '/auth/refresh') {
      await options.session;
      return signedIn ? json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }) : route.fulfill({ status: 204 });
    }
    if (path === '/me') {
      return json(route, 200, { id: 'u1', email: 'secreta@example.com', emailVerified: true, roles: ['USER'], username: 'ana', displayName: server.name });
    }
    if (path === '/me/profile') {
      server.name = (request.postDataJSON() as { displayName: string }).displayName;
      return json(route, 200, { id: 'u1', email: 'secreta@example.com', emailVerified: true, roles: ['USER'], username: 'ana', displayName: server.name });
    }
    if (path === '/me/highlights') return json(route, 200, { tripIds: [] });
    if (path === '/trips') return json(route, 200, { items: [], page: 0, size: 100, totalItems: 0 });
    if (path === '/public/trips') return json(route, 200, { items: trips, page: 0, size: 100, totalItems: trips.length });
    if (path === '/public/trips/islandia-2026') return json(route, 200, { ...islandiaTripView, authorUsername: 'ana', authorDisplayName: server.name });
    if (path === '/public/trips/islandia-2026/geometry') return json(route, 200, islandiaTripGeometry);
    if (path.startsWith('/public/users/')) {
      const username = path.slice('/public/users/'.length);
      if (username === 'nadie') return json(route, 404, { status: 404 });
      if (username === 'beto') await options.other;
      if (server.status !== 200) return json(route, server.status, { status: server.status });
      const index = Number(url.searchParams.get('page'));
      const size = Number(url.searchParams.get('size'));
      server.pages.push(index);
      return json(route, 200, {
        username,
        displayName: username === 'beto' ? 'Beto' : server.name,
        stats: { trips: trips.length, countries: 1, days: 11, stops: 30 },
        highlights,
        // La primera de la segunda página repite la última de la primera, como si se publicara algo entre medias.
        trips: { items: trips.slice(Math.max(index * size - 1, 0), (index + 1) * size), page: index, size, totalItems: trips.length },
      });
    }
    return json(route, 404, { status: 404 });
  });
  return server;
}

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

// Las capturas son para revisar a mano: en la CI, sin gráfica, capturar justo
// después de redimensionar falla.
async function shot(page: Page, name: string, isMobile: boolean) {
  if (process.env.CI) return;
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.screenshot({ path: `e2e/screenshots/15.7/${name}-${isMobile ? 'movil' : 'escritorio'}.png` });
}

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const edit = (page: Page) => page.getByRole('link', { name: 'Editar perfil', exact: true });
const overflow = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main');
    const scroller = main?.parentElement;
    return (scroller?.scrollWidth ?? 0) - (scroller?.clientWidth ?? 0);
  });

test('enseña nombre, cifras, destacados y viajes, sin autor repetido ni correo', async ({ page, isMobile }) => {
  await mockApi(page, { highlights: TRIPS.slice(0, 2) });
  await page.goto('/u/ana');
  await expect(title(page, 'Ana Viajera')).toBeVisible();
  await expect(page).toHaveTitle('Ana Viajera (@ana) · TripMap');
  await expect(page.locator('dl > div')).toHaveText(['Viajes3', 'País1', 'Días11', 'Paradas30']);
  await expect(page.getByRole('region', { name: 'Destacados' }).getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Todos sus viajes' }).getByRole('article')).toHaveCount(3);
  await expect(page.getByRole('main')).not.toContainText('Autor');
  await expect(page.getByRole('main')).not.toContainText('example.com');
  await expect(edit(page)).toHaveCount(0);
  await shot(page, 'destacados', isMobile);
});

test('con más de una página salen todos una vez, y sin destacados no hay apartado', async ({ page, isMobile }) => {
  const many = Array.from({ length: 103 }, (_, i) => card(`viaje-${i}`, `Viaje ${i}`));
  const server = await mockApi(page, { trips: many });
  await page.goto('/u/ana');
  await expect(page.getByRole('region', { name: 'Sus viajes' }).getByRole('article')).toHaveCount(103);
  await expect(page.getByRole('heading', { name: 'Destacados' })).toHaveCount(0);
  expect([...new Set(server.pages)].sort()).toEqual([0, 1]);
  await shot(page, 'sin-destacados', isMobile);
});

test('«Editar perfil» no asoma mientras carga la sesión y el dueño ve sus datos nuevos', async ({ page, isMobile }) => {
  let release: () => void = () => undefined;
  const session = new Promise<void>((resolve) => (release = resolve));
  await mockApi(page, { signedIn: true, session });
  await page.goto('/u/ana');
  await expect(title(page, 'Ana Viajera')).toBeVisible();
  await expect(edit(page)).toHaveCount(0);
  release();
  await expect(edit(page)).toBeVisible();
  await shot(page, 'dueno', isMobile);

  await edit(page).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Ana Nueva');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cambios guardados.' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver mi perfil' }).click();
  await expect(title(page, 'Ana Nueva')).toBeVisible();

  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Mi perfil' })).toHaveAttribute('href', '/u/ana');
});

test('con sesión, el perfil de otra persona no se puede editar', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/u/beto');
  await expect(title(page, 'Beto')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cuenta', exact: true })).toBeVisible();
  await expect(edit(page)).toHaveCount(0);
});

test('sin viajes públicos, tu perfil y el de otro', async ({ page, isMobile }) => {
  await mockApi(page, { trips: [], signedIn: true });
  await page.goto('/u/ana');
  await expect(page.getByText('Todavía no tienes viajes públicos.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a Mis viajes' })).toBeVisible();
  await shot(page, 'vacio', isMobile);
  await page.goto('/u/beto');
  await expect(page.getByText('Todavía no tiene viajes públicos.')).toBeVisible();
});

test('un usuario que no hay y un fallo de red que se reintenta', async ({ page, isMobile }) => {
  const server = await mockApi(page, { status: 500 });
  await page.goto('/u/nadie');
  await expect(title(page, 'Perfil no encontrado')).toBeVisible();
  await expect(page.getByText('No hay ningún perfil público en esta dirección.')).toBeVisible();
  await shot(page, '404', isMobile);
  await page.goto('/u/ana');
  await expect(title(page, 'No se ha podido cargar el perfil')).toBeVisible();
  server.status = 200;
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(title(page, 'Ana Viajera')).toBeVisible();
});

test('al pasar de un perfil a otro no quedan datos del anterior', async ({ page }) => {
  let release: () => void = () => undefined;
  const other = new Promise<void>((resolve) => (release = resolve));
  await mockApi(page, { other });
  await page.goto('/u/ana');
  await expect(title(page, 'Ana Viajera')).toBeVisible();
  await page.evaluate(() => {
    window.history.pushState({}, '', '/u/beto');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('status').filter({ hasText: 'Cargando el perfil…' })).toBeVisible();
  await expect(page.getByText('Ana Viajera')).toHaveCount(0);
  release();
  await expect(title(page, 'Beto')).toBeVisible();
});

test('el autor enlaza al perfil desde el listado y el viaje, y «atrás» vuelve', async ({ page, isMobile }) => {
  await mockApi(page);
  await page.goto('/#catalogo');
  const author = page.getByRole('article', { name: 'Islandia 2026' }).getByRole('link', { name: 'Ana Viajera' });
  expect((await author.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await author.click();
  await expect(title(page, 'Ana Viajera')).toBeVisible();

  await page.getByRole('article', { name: 'Islandia 2026' }).getByRole('link', { name: 'Islandia 2026' }).click();
  const signature = page.getByRole('link', { name: /Ana Viajera/ });
  await expect(signature).toBeVisible({ timeout: 30_000 });
  if (isMobile) expect((await signature.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.goBack();
  await expect(title(page, 'Ana Viajera')).toBeVisible();

  await page.goto('/t/islandia-2026');
  await expect(signature).toBeVisible({ timeout: 30_000 });
  await shot(page, 'viaje-autor', isMobile);
  await signature.click();
  await expect(page).toHaveURL(/\/u\/ana$/);
  await expect(title(page, 'Ana Viajera')).toBeVisible();
});

test('en la hoja recogida el autor también enlaza, con 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'La hoja es del móvil.');
  await page.setViewportSize({ width: 390, height: 500 });
  await mockApi(page, { name: LONG_NAME });
  await page.goto('/t/islandia-2026');
  const signature = page.getByRole('link', { name: LONG_NAME });
  await expect(signature).toBeVisible({ timeout: 30_000 });
  expect((await signature.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  if (!process.env.CI) await page.screenshot({ path: 'e2e/screenshots/15.7/hoja-compacta-movil.png' });
  await signature.tap();
  await expect(page).toHaveURL(/\/u\/ana$/);
});

test('un nombre de 50 caracteres no desborda', async ({ page, isMobile }) => {
  await mockApi(page, { name: LONG_NAME, signedIn: true });
  await page.goto('/u/ana');
  await expect(title(page, LONG_NAME)).toBeVisible();
  for (const width of isMobile ? [360, 390] : [1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await overflow(page)).toBe(0);
  }
  await shot(page, 'nombre-largo', isMobile);
});

const band = (page: Page) => page.getByTestId('profile-map');
const scrollTop = (page: Page) => page.evaluate(() => document.querySelector('main')?.parentElement?.scrollTop ?? 0);

/** Dónde ha caído cada punto, en píxeles de la franja, ya con el mapa quieto. */
async function mapPoints(page: Page): Promise<number[][]> {
  const canvas = page.getByTestId('profile-canvas');
  await expect(canvas).toHaveAttribute('data-points', /\[/, { timeout: 30_000 });
  return JSON.parse((await canvas.getAttribute('data-points')) ?? '[]') as number[][];
}

async function expectInside(page: Page, count: number) {
  const points = await mapPoints(page);
  expect(points).toHaveLength(count);
  const box = await band(page).boundingBox();
  for (const [x = -1, y = -1] of points) {
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(box?.width ?? 0);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(box?.height ?? 0);
  }
}

test('el mapa enseña todos los puntos, con la atribución, y ni se mueve ni para el desplazamiento', async ({ page, isMobile }) => {
  await mockApi(page);
  // El tamaño de las capturas desde el principio: redimensionar vuelve a encuadrar.
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto('/u/ana');
  await expectInside(page, 3);
  await expect(band(page).getByRole('link', { name: /Esri/i })).toBeVisible();
  await expect(band(page).locator('canvas')).not.toHaveAttribute('tabindex', /.*/);
  await expect(band(page).locator('.maplibregl-canvas-container')).toHaveAttribute('aria-hidden', 'true');
  await expect(band(page).locator('.maplibregl-marker')).toHaveCount(0);
  await shot(page, 'mapa-varios', isMobile);

  const before = await mapPoints(page);
  if (isMobile) {
    // Sin `touch-action: none`, el dedo desplaza la página.
    expect(await band(page).locator('canvas').evaluate((canvas) => getComputedStyle(canvas).touchAction)).toBe('auto');
    return;
  }
  const box = await band(page).boundingBox();
  await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 100);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(100);
  expect(await mapPoints(page)).toEqual(before);
});

test('con un solo punto y a ambos lados del antimeridiano', async ({ page, isMobile }) => {
  await mockApi(page, { trips: TRIPS.slice(0, 1) });
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto('/u/ana');
  await expectInside(page, 1);
  await shot(page, 'mapa-uno', isMobile);
  await page.unrouteAll();
  await mockApi(page, { trips: [card('fiyi', 'Fiyi', [178, -18]), card('samoa', 'Samoa', [-172, -14])] });
  await page.reload();
  await expectInside(page, 2);
  const [[a = 0] = [], [b = 0] = []] = await mapPoints(page);
  expect(Math.abs(a - b)).toBeLessThan((page.viewportSize()?.width ?? 0) / 2);
});

test('sin puntos no hay franja', async ({ page, isMobile }) => {
  await mockApi(page, { trips: [card('sin', 'Sin punto', null)] });
  await page.goto('/u/ana');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(band(page)).toHaveCount(0);
  await shot(page, 'mapa-sin-puntos', isMobile);
});

test('sin WebGL no hay franja y el perfil funciona', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: unknown) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
      return type.startsWith('webgl') ? null : original.call(this, type, options);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await mockApi(page);
  await page.goto('/u/ana');
  await expect(page.getByRole('article')).toHaveCount(3);
  await expect(band(page)).toHaveCount(0);
});

test('«Compartir perfil» copia el enlace limpio y, si no puede, lo enseña', async ({ page, isMobile }) => {
  // Sin diálogo del sistema y con un portapapeles que se puede hacer fallar.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          if (document.documentElement.dataset.noCopy !== undefined) return Promise.reject(new Error('sin permiso'));
          document.documentElement.dataset.copied = text;
          return Promise.resolve();
        },
      },
    });
  });
  await mockApi(page);
  await page.goto('/u/ana?utm=x#parte');
  const button = page.getByRole('button', { name: 'Compartir perfil' });
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  const notice = page.getByRole('status').filter({ hasText: 'Enlace copiado' });
  await expect(notice).toHaveCount(0);
  await button.click();
  await expect(notice).toBeVisible();
  const origin = new URL(page.url()).origin;
  await expect(page.locator('html')).toHaveAttribute('data-copied', `${origin}/u/ana`);

  // El aviso es de este perfil.
  await page.evaluate(() => {
    window.history.pushState({}, '', '/u/beto');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(title(page, 'Beto')).toBeVisible();
  await expect(notice).toHaveCount(0);

  await page.evaluate(() => (document.documentElement.dataset.noCopy = ''));
  await button.click();
  await expect(page.getByLabel('Copia este enlace')).toHaveValue(`${origin}/u/beto`);
  if (isMobile) expect(await overflow(page)).toBe(0);
});

test('tu perfil a 360 px lleva los dos botones sin desbordar', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Es el ancho del móvil.');
  await page.setViewportSize({ width: 360, height: 740 });
  await mockApi(page, { signedIn: true });
  await page.goto('/u/ana');
  await expect(edit(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartir perfil' })).toBeVisible();
  expect(await overflow(page)).toBe(0);
});

test('un usuario imposible no existe', async ({ page }) => {
  await mockApi(page);
  await page.goto('/u/a%2Fb');
  await expect(title(page, 'Perfil no encontrado')).toBeVisible();
});

test('«atrás» desde un viaje vuelve al mismo sitio de la lista', async ({ page }) => {
  await mockApi(page, { trips: [...Array.from({ length: 12 }, (_, i) => card(`viaje-${i}`, `Viaje ${i}`)), TRIPS[0]!] });
  await page.goto('/u/ana');
  const link = page.getByRole('article', { name: 'Islandia 2026' }).getByRole('link', { name: 'Islandia 2026' });
  await link.scrollIntoViewIfNeeded();
  const before = await scrollTop(page);
  expect(before).toBeGreaterThan(300);
  await link.click();
  await expect(page.getByRole('link', { name: /Ana Viajera/ })).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(link).toBeVisible();
  await expect.poll(() => scrollTop(page)).toBe(before);
});

test('en la hoja, la zona del autor no pisa el título ni los botones', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'La hoja es del móvil.');
  await page.setViewportSize({ width: 360, height: 560 });
  await mockApi(page);
  await page.goto('/t/islandia-2026');
  const signature = page.getByRole('link', { name: 'Ana Viajera' });
  await expect(signature).toBeVisible({ timeout: 30_000 });
  const link = await signature.boundingBox();
  const heading = await page.getByRole('heading', { level: 1 }).boundingBox();
  const start = await page.getByRole('button', { name: 'Empezar el viaje' }).boundingBox();
  expect(link?.height).toBeGreaterThanOrEqual(44);
  expect(link?.y ?? 0).toBeGreaterThanOrEqual((heading?.y ?? 0) + (heading?.height ?? 0) - 0.5);
  expect((link?.y ?? 0) + (link?.height ?? 0)).toBeLessThanOrEqual((start?.y ?? 0) + 0.5);

  // Recogida del todo: tocar el título la sube.
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = page.getByRole('region', { name: 'Islandia' });
  const height = async () => (await sheet.boundingBox())?.height ?? 0;
  const grabber = page.getByRole('button', { name: 'Ampliar la ficha del viaje' });
  await expect.poll(height).toBeGreaterThan(300);
  await grabber.hover();
  const box = await grabber.boundingBox();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 10);
  await page.mouse.down();
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (await height()), { steps: 5 });
  await page.mouse.up();
  await expect.poll(height).toBeCloseTo(100, 0);
  await page.getByRole('heading', { level: 1, name: 'Islandia' }).tap({ position: { x: 20, y: 26 } }); // La parte de arriba es del asa, que llega a 44 px.
  await expect.poll(height).toBeGreaterThan(300);
  await expect(page).toHaveURL(/\/t\/islandia-2026/);
});
