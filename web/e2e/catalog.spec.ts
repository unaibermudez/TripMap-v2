import { test as base, expect, type Page } from '@playwright/test';

interface Trip {
  slug: string;
  title: string;
  kind: 'JOURNEY' | 'TEMPLATE';
  point: [number, number] | null;
  coverSrc?: string;
  author?: string;
}

const card = ({ slug, title, kind, point, coverSrc = null, author }: Omit<Trip, 'coverSrc'> & { coverSrc?: string | null }) => ({
  id: slug,
  slug,
  title,
  description: null,
  kind,
  startDate: kind === 'JOURNEY' ? '2026-04-29' : null,
  days: 11,
  stops: 30,
  coverSrc,
  coverWidth: coverSrc === null ? null : 1600,
  coverHeight: coverSrc === null ? null : 900,
  coverFocus: null,
  authorUsername: author === undefined ? null : 'autor',
  authorDisplayName: author ?? null,
  point,
});

const COVER = '/media/00000000-0000-0000-0000-000000000001/large';
const ISLANDIA: Trip = { slug: 'islandia-2026', title: 'Islandia 2026', kind: 'JOURNEY', point: [-19, 64], coverSrc: COVER };
// Cerca uno de otro: a escala de mundo salen agrupados, y al acercarse se separan.
const DOLOMITAS: Trip = { slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', kind: 'TEMPLATE', point: [11.8, 46.5] };
const VASCA: Trip = { slug: 'costa-vasca', title: 'Costa Vasca en 3 días', kind: 'TEMPLATE', point: [-1, 43.3] };
const SIN_PUNTO: Trip = { slug: 'sin-punto', title: 'Todavía sin paradas', kind: 'TEMPLATE', point: null };
const NAMIBIA: Trip = { slug: 'namibia', title: 'Namibia', kind: 'TEMPLATE', point: [17, -22] };
const TODOS = [ISLANDIA, DOLOMITAS, VASCA, NAMIBIA, SIN_PUNTO];

/** MapLibre decodifica las teselas: tienen que ser una imagen de verdad. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const TITLE = 'Viajes parada a parada, sobre el mapa';

const list = (page: Page) => page.getByRole('region', { name: 'Viajes e itinerarios' });
const world = (page: Page) => page.getByTestId('world-map');
const filters = (page: Page) => page.getByRole('group', { name: 'Filtrar por tipo' });
const titles = (page: Page) => list(page).getByRole('heading', { level: 3 }).allTextContents();

interface Server {
  calls: number;
}

async function mockApi(page: Page, trips: Trip[] = TODOS, { registration = false, status = 200 } = {}): Promise<Server> {
  const server: Server = { calls: 0 };
  const image = { status: 200, contentType: 'image/png', body: PNG };
  await page.route('**/services.arcgisonline.com/**', (route) => route.fulfill(image));
  await page.route('**/media/**', (route) => route.fulfill(image));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const json = (code: number, body: unknown) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/v1/public/trips') {
      server.calls += 1;
      const index = Number(url.searchParams.get('page'));
      const size = Number(url.searchParams.get('size'));
      const items = trips.slice(index * size, (index + 1) * size).map(card);
      return json(status, status === 200 ? { items, page: index, size, totalItems: trips.length } : { status });
    }
    if (url.pathname === '/api/v1/auth/providers') return json(200, { google: false, registration });
    if (url.pathname === '/api/v1/auth/refresh') return json(401, { status: 401 });
    return json(404, { status: 404 });
  });
  return server;
}

interface Marker {
  slugs: string[];
  x: number;
  y: number;
}

/** Lo que pinta el mapa cuando se queda quieto: cada icono, con sus viajes y dónde cae. */
async function markers(page: Page): Promise<Marker[]> {
  const raw = await page.getByTestId('world-canvas').getAttribute('data-markers');
  return raw === null ? [] : (JSON.parse(raw) as Marker[]);
}

/** Espera al icono que lleva esos viajes y lo pulsa. */
async function tapMarker(page: Page, ...slugs: string[]): Promise<void> {
  const key = [...slugs].sort().join();
  const find = async () => (await markers(page)).find((marker) => marker.slugs.join() === key);
  await expect.poll(async () => (await find()) !== undefined).toBe(true);
  const marker = await find();
  if (marker === undefined) throw new Error(`sin icono para ${key}`);
  await page.mouse.click(marker.x, marker.y);
}

const painted = async (page: Page) => (await markers(page)).flatMap((marker) => marker.slugs).sort();

const showList = (page: Page, isMobile: boolean) => page.getByRole('button', { name: isMobile ? 'Ver listado' : 'Listado' }).click();
const showMap = (page: Page, isMobile: boolean) => page.getByRole('button', { name: isMobile ? 'Ver mapa' : 'Mapa', exact: true }).click();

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

test.describe('la portada es un mapa del mundo', () => {
  test('abre en mapa plano con los viajes dentro, su atribución y los enlaces legales', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(new URL(request.url()).pathname));
    await mockApi(page);
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
    await expect(world(page)).toHaveAttribute('data-projection', 'mercator');
    // Sin el que no tiene punto.
    await expect.poll(() => painted(page)).toEqual(['costa-vasca', 'dolomitas-5-dias', 'islandia-2026', 'namibia']);
    await expect(page.locator('.maplibregl-marker')).toHaveCount(0);
    await expect(page.getByText('Imágenes: Esri, Maxar', { exact: false })).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Condiciones de uso' })).toHaveAttribute('href', '/condiciones');
    await expect(page.getByRole('link', { name: 'Política de privacidad' })).toHaveAttribute('href', '/privacidad');
    await expect(page.getByRole('link', { name: 'Créditos de las fotos' })).toBeInViewport();
    // La foto se pide en miniatura, nunca entera.
    await expect.poll(() => requested).toContain(COVER.replace('large', 'thumb'));
    expect(requested).not.toContain(COVER);
  });

  test('recorre todas las páginas de la API', async ({ page }) => {
    const many = Array.from({ length: 101 }, (_, i): Trip => ({ slug: `v${i}`, title: `Viaje ${i}`, kind: 'TEMPLATE', point: null }));
    const server = await mockApi(page, many);
    await page.goto('/#catalogo');
    await expect(list(page).getByRole('heading', { level: 3 })).toHaveCount(101);
    expect(server.calls).toBe(2);
  });

  test('tocar un viaje lo abre; en móvil, antes sale su tarjeta', async ({ page, isMobile }) => {
    await mockApi(page);
    await page.goto('/');
    await tapMarker(page, 'namibia');
    if (isMobile) {
      const picked = page.getByRole('region', { name: 'Namibia' });
      await expect(picked).toBeFocused();
      await expect(picked).toContainText('Itinerario, 11 días, 30 paradas');
      await expect(page.getByRole('button', { name: 'Globo' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(picked).toHaveCount(0);
      await tapMarker(page, 'namibia');
      await picked.getByRole('button', { name: 'Cerrar' }).click();
      await expect(picked).toHaveCount(0);
      await tapMarker(page, 'namibia');
      await picked.getByRole('link', { name: 'Abrir' }).click();
    }
    await expect(page).toHaveURL(/\/t\/namibia$/);
  });

  test('pulsar un grupo acerca el mapa hasta separarlo', async ({ page }) => {
    await mockApi(page, [DOLOMITAS, VASCA]);
    await page.goto('/');
    await tapMarker(page, 'dolomitas-5-dias', 'costa-vasca');
    await expect.poll(async () => (await markers(page)).map((marker) => marker.slugs.length)).toEqual([1, 1]);
    await expect(page).toHaveURL(/\/$/);
  });

  test('dos viajes en el mismo punto se ofrecen en una lista', async ({ page }) => {
    await mockApi(page, [NAMIBIA, { ...VASCA, point: NAMIBIA.point }]);
    await page.goto('/');
    await tapMarker(page, 'namibia', 'costa-vasca');
    const picker = page.getByRole('region', { name: '2 viajes en este sitio' });
    await expect(picker.getByRole('link')).toHaveCount(2);
    await picker.getByRole('link', { name: /Costa Vasca/ }).click();
    await expect(page).toHaveURL(/\/t\/costa-vasca$/);
  });

  test('el globo se pone y se quita, y sigue agrupando', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    const globe = page.getByRole('button', { name: 'Globo' });
    await expect(globe).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => painted(page)).toHaveLength(4);

    await globe.click();
    await expect(globe).toHaveAttribute('aria-pressed', 'true');
    await expect(world(page)).toHaveAttribute('data-projection', 'globe');
    await expect.poll(async () => (await markers(page)).some((marker) => marker.slugs.length > 1)).toBe(true);

    await globe.click();
    await expect(world(page)).toHaveAttribute('data-projection', 'mercator');
  });

  test('con el teclado se llega al listado, que tiene todos los viajes', async ({ page, isMobile }) => {
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByText('Para recorrer los viajes con teclado o lector de pantalla, cambia al listado.')).toBeAttached();
    const toggle = page.getByRole('button', { name: isMobile ? 'Ver listado' : 'Listado' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(list(page).getByRole('link', { name: 'Todavía sin paradas' })).toBeVisible();
    await expect.poll(() => titles(page)).toHaveLength(TODOS.length);
  });

  test('recuerda la vista al volver de un viaje y al recargar', async ({ page, isMobile }) => {
    await mockApi(page);
    await page.goto('/');
    await showList(page, isMobile);
    await list(page).getByRole('link', { name: 'Namibia' }).click();
    await expect(page).toHaveURL(/\/t\/namibia$/);
    await page.goBack();
    await expect(list(page)).toBeVisible();
    await page.reload();
    await expect(list(page)).toBeVisible();
    await showMap(page, isMobile);
    await page.reload();
    await expect(world(page)).toBeVisible();
  });

  test('sin almacenamiento funciona igual y «atrás» vuelve a la misma vista', async ({ page, isMobile }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new Error('bloqueado');
        },
      });
    });
    await mockApi(page);
    await page.goto('/');
    await expect(world(page)).toBeVisible();
    await showList(page, isMobile);
    await list(page).getByRole('link', { name: 'Namibia' }).click();
    await expect(page).toHaveURL(/\/t\/namibia$/);
    await page.goBack();
    await expect(list(page)).toBeVisible();
  });

  test('#catalogo abre el listado y «Mapa» limpia la dirección', async ({ page, isMobile }) => {
    await mockApi(page);
    await page.goto('/#catalogo');
    await expect(list(page)).toBeVisible();
    await showMap(page, isMobile);
    await expect(page).toHaveURL(/\/$/);
    await expect(world(page)).toBeVisible();
  });

  test('sin WebGL se abre el listado y lo dice', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: unknown) => unknown;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
        return type.startsWith('webgl') ? null : original.call(this, type, options);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('No se ha podido cargar el mapa');
    await expect.poll(() => titles(page)).toHaveLength(TODOS.length);
    await expect(world(page)).toHaveCount(0);
  });

  test('si la API falla, ofrece reintentar en las dos vistas', async ({ page, isMobile }) => {
    await mockApi(page, TODOS, { status: 500 });
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('No se han podido cargar los viajes.');
    await expect(page.getByRole('link', { name: 'Reintentar' })).toBeVisible();
    await showList(page, isMobile);
    await expect(list(page).getByRole('alert')).toContainText('No se han podido cargar los viajes.');
  });

  test('mientras carga lo dice, y sin viajes avisa', async ({ page }) => {
    await mockApi(page, []);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/public/trips?**', async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto('/');
    await expect(page.getByRole('status').filter({ hasText: 'Cargando los viajes…' })).toBeVisible();
    release();
    await expect(page.getByText('Todavía no hay viajes ni itinerarios publicados.')).toBeVisible();
  });

  for (const registration of [false, true]) {
    test(`con el registro ${registration ? 'abierto se ofrece' : 'cerrado nada lleva a'} crear cuenta`, async ({ page }) => {
      await mockApi(page, TODOS, { registration });
      const providers = page.waitForResponse('**/api/v1/auth/providers');
      await page.goto('/');
      await providers;
      await expect(page.getByRole('banner').getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
      await expect(page.locator('a[href^="/registro"]')).toHaveCount(registration ? 1 : 0);
      await expect(page.locator('a[href^="/mis-viajes"]')).toHaveCount(0);
    });
  }

  test('a 320 px la cabecera cabe y la tarjeta no tapa la atribución', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Disposición de móvil.');
    await page.setViewportSize({ width: 320, height: 568 });
    await mockApi(page, [NAMIBIA], { registration: true });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('link', { name: /TripMap/ })).toBeInViewport({ ratio: 1 });
    await tapMarker(page, 'namibia');
    const [picked, attribution] = [await page.getByRole('region', { name: 'Namibia' }).boundingBox(), await page.locator('.maplibregl-ctrl-attrib').boundingBox()];
    expect((picked?.y ?? 0) + (picked?.height ?? 0)).toBeLessThanOrEqual(attribution?.y ?? 0);
  });
});

test.describe('filtros del listado', () => {
  test('cada filtro cambia la lista y la URL, sin volver a pedir los viajes', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/?tipo=raro');
    await expect(filters(page).getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => titles(page)).toHaveLength(TODOS.length);

    await filters(page).getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(page).toHaveURL(/\/\?tipo=hechos$/);
    await expect.poll(() => titles(page)).toEqual(['Islandia 2026']);

    await filters(page).getByRole('button', { name: 'Itinerarios' }).click();
    await expect.poll(() => titles(page)).toHaveLength(TODOS.length - 1);
    await page.goBack();
    await expect.poll(() => titles(page)).toEqual(['Islandia 2026']);

    // Sin filtro se sigue en el listado, aunque la vista recordada sea el mapa.
    await filters(page).getByRole('button', { name: 'Todos' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => titles(page)).toHaveLength(TODOS.length);
    expect(server.calls).toBe(1);

    // El enlace a «/» estando ya en «/» vuelve a leerlos.
    await page.getByRole('banner').getByRole('link', { name: /TripMap/ }).click();
    await expect.poll(() => server.calls).toBe(2);
  });

  test('conserva #catalogo y se maneja con el teclado', async ({ page }) => {
    await mockApi(page);
    await page.goto('/#catalogo');
    const button = filters(page).getByRole('button', { name: 'Itinerarios' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/\?tipo=itinerarios#catalogo$/);
    await expect(button).toBeFocused();
  });

  test('si el filtro no deja nada, lo dice', async ({ page }) => {
    await mockApi(page, [ISLANDIA]);
    await page.goto('/?tipo=itinerarios');
    await expect(list(page).getByText('Todavía no hay itinerarios publicados.')).toBeVisible();
    await expect(list(page).locator('article')).toHaveCount(0);
  });
});

test.describe('tarjetas con tipo y autor', () => {
  const LONG: Trip = {
    slug: 'largo',
    title: 'Vuelta completa por carretera a la península con todos los desvíos que fueron saliendo '.repeat(3).slice(0, 200),
    kind: 'JOURNEY',
    point: [-3, 40],
    author: 'Maximiliana Fernández de Córdoba y Villavicencio'.padEnd(50, 'o'),
  };

  test('cada tarjeta dice qué es y quién lo firma; sin autor no queda nada', async ({ page }) => {
    await mockApi(page, [{ ...ISLANDIA, author: 'Ana Pérez' }, NAMIBIA]);
    await page.goto('/#catalogo');
    const islandia = list(page).getByRole('article', { name: 'Islandia 2026' });
    await expect(islandia).toContainText('Viaje hecho, 11 días, 30 paradas');
    await expect(islandia).toContainText('Autor: Ana Pérez');
    await expect(islandia.getByRole('link', { name: 'Ana Pérez' })).toHaveAttribute('href', '/u/autor');
    await expect(islandia.getByRole('button', { name: 'Copiar y editar' })).toBeVisible();
    const namibia = list(page).getByRole('article', { name: 'Namibia' });
    await expect(namibia).toContainText('Itinerario, 11 días, 30 paradas');
    await expect(namibia).not.toContainText('Autor');
    await expect(namibia).not.toContainText('undefined');
    await expect(list(page).getByRole('status')).toHaveText('2 resultados');
    await filters(page).getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(list(page).getByRole('status')).toHaveText('1 resultado');
  });

  test('un título y un nombre larguísimos no rompen la tarjeta', async ({ page, isMobile }) => {
    await mockApi(page, [LONG, { ...ISLANDIA, author: 'Ana Pérez' }, NAMIBIA]);
    await page.goto('/#catalogo');
    for (const width of isMobile ? [360, 390] : [1440]) {
      await page.setViewportSize({ width, height: isMobile ? 844 : 900 });
      const article = list(page).getByRole('article').first();
      await expect(article).toBeVisible();
      expect(await article.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      expect((await article.boundingBox())?.width).toBeLessThanOrEqual(width - 32);
      if (width !== 360) await page.screenshot({ path: `e2e/screenshots/15.6/listado-${width}.png` });
    }
    await filters(page).getByRole('button', { name: 'Itinerarios' }).click();
    await expect.poll(() => titles(page)).toEqual(['Namibia']);
    await page.screenshot({ path: `e2e/screenshots/15.6/filtro-${isMobile ? 390 : 1440}.png` });
  });

  test('tras filtrar desde un enlace, abrir un viaje y volver sigue en el listado', async ({ page }) => {
    await mockApi(page);
    await page.goto('/?tipo=hechos');
    await filters(page).getByRole('button', { name: 'Todos' }).click();
    await list(page).getByRole('link', { name: 'Namibia' }).click();
    await expect(page).toHaveURL(/\/t\/namibia$/);
    await page.goBack();
    await expect(list(page)).toBeVisible();
  });

  test('en el mapa, los títulos largos no quitan ningún viaje', async ({ page, isMobile }) => {
    const trips: Trip[] = [
      { slug: 'noruega', title: 'Noruega: fiordos y Lofoten en 12 días', kind: 'JOURNEY', point: [9, 62], coverSrc: COVER },
      { slug: 'escocia', title: 'Escocia en 9 días', kind: 'TEMPLATE', point: [-4.5, 57], coverSrc: COVER },
      { slug: 'oeste', title: 'Oeste de Estados Unidos en 15 días', kind: 'TEMPLATE', point: [-68, 37], coverSrc: COVER },
      { ...ISLANDIA },
      { ...NAMIBIA },
    ];
    await mockApi(page, trips);
    await page.goto('/');
    await expect.poll(() => painted(page)).toEqual(trips.map((trip) => trip.slug).sort());
    // Las fotos llegan después del primer pintado.
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `e2e/screenshots/15.6/mapa-${isMobile ? 390 : 1440}.png` });
  });
});
