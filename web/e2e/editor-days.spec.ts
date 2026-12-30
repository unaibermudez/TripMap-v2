import { test as base, expect, type Page, type Route } from '@playwright/test';
import { islandiaTripView } from '../src/fixtures/islandiaApi';

/** El editor por días: escribir sitios, contarlos, quitar con «Deshacer» y no perder nada al guardar. */

const PLACES = [
  { name: 'Saint-Malo', country: 'FR', coords: [-2.0257, 48.6493] },
  { name: 'Monte Saint-Michel', country: 'FR', coords: [-1.5115, 48.636] },
  { name: 'Cabo Fréhel', country: 'FR', coords: [-2.3188, 48.6842] },
  { name: 'Dinan', country: 'FR', coords: [-2.0486, 48.4537] },
];

interface Photo {
  src: string;
  caption: string | null;
  date: string | null;
  width: number;
  height: number;
  focus: number[] | null;
}
interface Stop {
  id?: string | null;
  slug?: string | null;
  name: string;
  title: string;
  country: string;
  coords: number[];
  dayStart: number;
  dayEnd: number | null;
  body: string;
  arrivalMode: string | null;
  arrivalVia: unknown[];
  photos: Photo[];
}
interface Document {
  chapters: { id?: string | null; title: string; subtitle: string | null; color: string; stops: Stop[] }[];
}

const stop = (id: string, name: string, dayStart: number, extra: Partial<Stop> = {}): Stop => ({
  id, slug: id, name, title: name, country: 'FR', coords: [-2, 48.6], dayStart, dayEnd: null, body: '', arrivalMode: 'car', arrivalVia: [], photos: [], ...extra,
});

const BRETANA: Document = {
  chapters: [
    {
      id: 'c1', title: 'Capítulo 1', subtitle: null, color: '#a8620f',
      stops: [
        stop('s1', 'Saint-Malo', 1, { arrivalMode: null, coords: [-2.0257, 48.6493] }),
        stop('s2', 'Monte Saint-Michel', 1, {
          coords: [-1.5115, 48.636],
          title: 'La marea',
          body: 'La marea subía más rápido de lo que esperábamos.',
          arrivalMode: 'bus',
          arrivalVia: [[-1.8, 48.6]],
          photos: [{ src: '/media/3f2504e0-4f89-41d3-9a0c-0305e82c3301/large', caption: 'La abadía', date: null, width: 1200, height: 800, focus: null }],
        }),
        stop('s3', 'Cabo Fréhel', 2, { coords: [-2.3188, 48.6842] }),
        stop('s4', 'Dinan', 2, { coords: [-2.0486, 48.4537] }),
      ],
    },
  ],
};

interface Server {
  puts: Document[];
}

async function mockApi(page: Page, initial: Document, title = 'Bretaña en coche'): Promise<Server> {
  const server: Server = { puts: [] };
  let document = structuredClone(initial);
  let version = 1;
  const trip = {
    id: 't1', slug: 'bretana', title, description: null, idea: false, visibility: 'PRIVATE', startDate: null,
    featured: false, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', canEdit: true,
  };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });

  await page.route('**/media/**', (route) => route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACw=', 'base64') }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1') return json(route, 200, { ...trip, version }, { ETag: `"${version}"` });
    if (path === '/trips/t1/geometry') {
      const leg = (stopId: string, distanceM: number) => ({
        type: 'Feature', properties: { stopId, source: 'OSRM', distanceM, durationS: 3600 }, geometry: { type: 'LineString', coordinates: [[-2, 48.6], [-2.1, 48.6]] },
      });
      return json(route, 200, { type: 'FeatureCollection', features: [leg('s2', 57000), leg('s3', 93000), leg('s4', 44000)] });
    }
    if (path === '/trips/t1/itinerary') {
      if (request.method() === 'PUT') {
        document = request.postDataJSON() as Document;
        server.puts.push(structuredClone(document));
        version += 1;
        // Como la API: pone id y slug a lo nuevo.
        for (const [c, chapter] of document.chapters.entries()) {
          chapter.id ??= `cn${c}`;
          for (const [s, saved] of chapter.stops.entries()) {
            saved.id ??= `sn${c}-${s}`;
            saved.slug ??= saved.id;
          }
        }
      }
      return json(route, 200, document, { ETag: `"${version}"` });
    }
    if (path === '/geocode') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      return json(route, 200, PLACES.filter((place) => place.name.toLowerCase().includes(q)).map((place) => ({ ...place, displayName: `${place.name}, Francia` })));
    }
    return json(route, 404, { status: 404, title: 'Not Found' });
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

const EDITOR = '/mis-viajes/t1/editar';
const search = (page: Page) => page.getByRole('combobox', { name: /^(Primera|Siguiente) parada/ });
const row = (page: Page, name: string) => page.getByRole('list', { name: 'Paradas' }).getByRole('button', { name: new RegExp(`^\\d+ ${name}`) });
const rowNames = (page: Page) => page.locator('[id^="stop-row-"]');

/** Se guarda solo: espera a que no quede nada pendiente y devuelve lo último que se ha enviado. */
async function saved(page: Page, server: Server): Promise<Document | undefined> {
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
  return server.puts.at(-1);
}

test('un viaje de cuatro paradas en dos días, solo con el teclado', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Con teclado se prueba en escritorio.');
  const server = await mockApi(page, { chapters: [] });
  await page.goto(EDITOR);
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveAccessibleName('Primera parada');

  const add = async (name: string, next: string) => {
    await page.keyboard.type(name);
    await expect(page.getByRole('option', { name: new RegExp(name) })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(row(page, name)).toBeVisible();
    // El foco sigue en el buscador, vacío y listo para la siguiente.
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toHaveAccessibleName(next);
  };
  await add('Saint-Malo', 'Siguiente parada, día 1');
  await add('Monte Saint-Michel', 'Siguiente parada, día 1');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pasar al día 2' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveAccessibleName('Siguiente parada, día 2');
  await add('Cabo Fréhel', 'Siguiente parada, día 2');
  await add('Dinan', 'Siguiente parada, día 2');

  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Día 1', 'Día 2']);
  // Con un solo capítulo no se nombra.
  await expect(page.getByText('Capítulo 1')).toHaveCount(0);
  const [chapter, ...others] = (await saved(page, server))?.chapters ?? [];
  expect(others).toEqual([]);
  expect(chapter?.title).toBe('Capítulo 1');
  expect(chapter?.stops.map((s) => [s.name, s.title, s.country, s.coords, s.dayStart, s.arrivalMode])).toEqual([
    ['Saint-Malo', 'Saint-Malo', 'FR', PLACES[0]?.coords, 1, null],
    ['Monte Saint-Michel', 'Monte Saint-Michel', 'FR', PLACES[1]?.coords, 1, 'car'],
    ['Cabo Fréhel', 'Cabo Fréhel', 'FR', PLACES[2]?.coords, 2, 'car'],
    ['Dinan', 'Dinan', 'FR', PLACES[3]?.coords, 2, 'car'],
  ]);
});

test('quitar una parada no pregunta y «Deshacer» la devuelve entera a su sitio', async ({ page }) => {
  const server = await mockApi(page, BRETANA);
  await page.goto(EDITOR);
  await expect(rowNames(page)).toHaveText([/Saint-Malo/, /Monte Saint-Michel/, /Cabo Fréhel/, /Dinan/]);
  await row(page, 'Monte Saint-Michel').click();
  await page.getByRole('button', { name: 'Quitar parada' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(rowNames(page)).toHaveText([/Saint-Malo/, /Cabo Fréhel/, /Dinan/]);
  await expect(page.getByText('Monte Saint-Michel, quitada')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(rowNames(page)).toHaveText([/Saint-Malo/, /Monte Saint-Michel/, /Cabo Fréhel/, /Dinan/]);
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0);

  // Un cambio en otra parada, para poder guardar: lo demás tiene que salir como llegó.
  await row(page, 'Dinan').click();
  await page.getByLabel('Qué pasó aquí').fill('Murallas.');
  const sent = await saved(page, server);
  const before = BRETANA.chapters[0]?.stops ?? [];
  const after = sent?.chapters[0]?.stops ?? [];
  expect(after.map((s) => s.name)).toEqual(before.map((s) => s.name));
  expect(after[1]).toEqual(before[1]);
  expect(after[2]).toEqual(before[2]);
});

test('quitar la primera parada: la siguiente se queda sin llegada, y deshacer se la devuelve', async ({ page }) => {
  const server = await mockApi(page, BRETANA);
  await page.goto(EDITOR);
  await row(page, 'Saint-Malo').click();
  await page.getByRole('button', { name: 'Quitar parada' }).click();
  await expect(rowNames(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await row(page, 'Monte Saint-Michel').click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await expect(page.getByLabel('Llegada en')).toHaveValue('bus');
  await expect(page.getByText('1 punto intermedio en el tramo de llegada')).toBeVisible();
  await page.getByLabel('Qué pasó aquí').fill('Otra cosa.');
  const sent = await saved(page, server);
  expect(sent?.chapters[0]?.stops[1]).toMatchObject({ arrivalMode: 'bus', arrivalVia: [[-1.8, 48.6]] });
});

test('cambiar el día de una parada la lleva a su grupo sin que los días retrocedan', async ({ page }) => {
  const server = await mockApi(page, BRETANA);
  await page.goto(EDITOR);
  await row(page, 'Saint-Malo').click();
  await page.getByRole('group', { name: 'Parada 1' }).getByLabel('Día', { exact: true }).selectOption('2');
  await expect(rowNames(page)).toHaveText([/Monte Saint-Michel/, /Cabo Fréhel/, /Dinan/, /Saint-Malo/]);
  const sent = await saved(page, server);
  const stops = sent?.chapters[0]?.stops ?? [];
  expect(stops.map((s) => s.dayStart)).toEqual([1, 2, 2, 2]);
  expect(stops[0]?.arrivalMode).toBeNull();
  expect(stops[3]?.arrivalMode).toBe('bus');
});

test('un viaje con capítulos, como Islandia, no pierde nada al guardar', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Lo que se envía no depende de la pantalla.');
  const initial = structuredClone(islandiaTripView.itinerary) as Document;
  const server = await mockApi(page, initial, 'Islandia');
  await page.goto(EDITOR);
  for (const [i, chapter] of initial.chapters.entries()) {
    await expect(page.getByRole('region', { name: `Capítulo ${i + 1}: ${chapter.title}` })).toBeVisible();
  }
  const first = initial.chapters[0]?.stops[0];
  if (first === undefined) throw new Error('Islandia no tiene paradas');
  await page.getByRole('button', { name: `1 ${first.name}`, exact: true }).click();
  await page.getByLabel('Qué pasó aquí').fill('Aterrizamos.');
  const sent = await saved(page, server);

  const expected = structuredClone(initial);
  const changed = expected.chapters[0]?.stops[0];
  if (changed !== undefined) changed.body = 'Aterrizamos.';
  expect(sent).toEqual(expected);
});

test('agrupar en capítulos desde las opciones, y uno que se queda sin paradas desaparece', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El flujo del editor se prueba en escritorio.');
  const server = await mockApi(page, BRETANA);
  await page.goto(EDITOR);
  await expect(page.getByRole('region', { name: /^Capítulo/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Opciones del viaje' }).click();
  await page.getByLabel(/empieza uno en/).selectOption({ label: '4. Dinan' });
  await page.getByRole('button', { name: 'Crear capítulo' }).click();
  const title = page.getByRole('group', { name: 'Capítulo 2' }).getByLabel('Título del capítulo');
  await expect(title).toBeFocused();
  await page.keyboard.type('Tierra adentro');
  await expect(page.getByRole('region', { name: 'Capítulo 2: Tierra adentro' })).toBeVisible();

  await row(page, 'Dinan').click();
  await page.getByRole('button', { name: 'Quitar parada' }).click();
  await expect(page.getByRole('region', { name: /^Capítulo/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByRole('region', { name: 'Capítulo 2: Tierra adentro' })).toBeVisible();
  const sent = await saved(page, server);
  expect(sent?.chapters.map((c) => [c.title, c.stops.map((s) => s.name)])).toEqual([
    ['Capítulo 1', ['Saint-Malo', 'Monte Saint-Michel', 'Cabo Fréhel']],
    ['Tierra adentro', ['Dinan']],
  ]);
});

test('recorrer «Capítulo» con las flechas no pierde el capítulo de la parada: «Deshacer» lo devuelve entero', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El flujo del editor se prueba en escritorio.');
  const [first, second, third, fourth] = BRETANA.chapters[0]?.stops ?? [];
  if (first === undefined || second === undefined || third === undefined || fourth === undefined) throw new Error('faltan paradas');
  const chapter = (id: string, title: string, stops: (typeof first)[]) => ({ id, title, subtitle: `Sub ${title}`, color: '#123456', stops });
  const document = { chapters: [chapter('c1', 'Costa', [first, second]), chapter('c2', 'Cabo', [third]), chapter('c3', 'Tierra adentro', [fourth])] };
  const server = await mockApi(page, document);
  await page.goto(EDITOR);
  await row(page, 'Dinan').click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  const select = page.getByRole('group', { name: 'Parada 4' }).getByLabel('Capítulo');
  await select.focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('region', { name: /^Capítulo/ })).toHaveCount(2);
  await expect(page.getByText('Capítulo «Tierra adentro», sin paradas')).toBeVisible();
  const moved = page.getByRole('group', { name: /^Parada \d$/ }).getByLabel('Capítulo');
  await expect(moved).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(moved).toHaveValue('c1');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByRole('region', { name: 'Capítulo 3: Tierra adentro' })).toBeVisible();
  await expect(row(page, 'Dinan')).toBeFocused();
  await page.getByLabel('Qué pasó aquí').fill('Murallas.');
  const sent = await saved(page, server);
  const expected = structuredClone(document);
  const dinan = expected.chapters[2]?.stops[0];
  if (dinan !== undefined) dinan.body = 'Murallas.';
  // Si entre medias se guardó sin él, el capítulo vuelve como nuevo: el servidor le da otro id.
  const restored = sent?.chapters[2];
  if (restored !== undefined) restored.id = 'c3';
  expect(sent).toEqual(expected);
});

test('a 390 px el mapa va encima, la lista debajo y nada se corta', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const server = await mockApi(page, BRETANA);
  await page.goto(EDITOR);
  await expect(page.getByRole('tablist')).toHaveCount(0);
  const map = page.getByTestId('editor-map-slot');
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  expect(box?.height).toBe(230);
  expect(box?.width).toBe(390);
  await expect(map.getByText('4 paradas')).toBeVisible();
  const first = await row(page, 'Saint-Malo').boundingBox();
  expect(first?.y).toBeGreaterThan((box?.y ?? 0) + 230);
  expect(first?.height).toBeGreaterThanOrEqual(44);

  // El buscador sube al enfocarlo: con el teclado en pantalla quedan a la vista él y sus resultados.
  await search(page).click();
  await expect.poll(async () => (await search(page).boundingBox())?.y).toBeLessThan(200);
  await page.keyboard.type('Dinan');
  const option = page.getByRole('option', { name: /Dinan/ });
  await expect(option).toBeVisible();
  const optionBox = await option.boundingBox();
  expect((optionBox?.y ?? 844) + (optionBox?.height ?? 0)).toBeLessThan(844 / 2);
  await option.click();
  await expect(rowNames(page)).toHaveCount(5);
  await expect(search(page)).toBeFocused();
  await row(page, 'Monte Saint-Michel').click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  const sent = await saved(page, server);
  expect(sent?.chapters[0]?.stops).toHaveLength(5);

  // Al quitar una parada el foco va a la que ocupa su hueco, no al buscador: sacaría el teclado.
  await page.getByRole('button', { name: 'Quitar parada' }).click();
  await expect(rowNames(page)).toHaveCount(4);
  await expect(row(page, 'Cabo Fréhel')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeInViewport();
  // El aviso va debajo de la lista: al buscador no lo tapa.
  await search(page).scrollIntoViewIfNeeded();
  const searchBox = await search(page).boundingBox();
  const offerBox = await page.getByRole('status').filter({ hasText: 'quitada' }).boundingBox();
  expect((searchBox?.y ?? 844) + (searchBox?.height ?? 0)).toBeLessThanOrEqual(offerBox?.y ?? 0);
});

test('al colocar en el mapa se cancela la búsqueda a medias: sus resultados no se abren después', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El flujo del editor se prueba en escritorio.');
  await mockApi(page, BRETANA);
  // Una respuesta que no llega: así la búsqueda sigue en curso al colocar.
  await page.route('**/api/v1/geocode?*', () => undefined);
  await page.goto(EDITOR);
  const asked = page.waitForRequest('**/api/v1/geocode?*');
  await search(page).fill('Dinan');
  const request = await asked;
  await page.getByRole('button', { name: 'Colocar «Dinan» en el mapa' }).click();
  await expect(page.getByText('Toca el mapa para colocar la parada')).toBeVisible();
  await expect(search(page)).toHaveValue('');
  await expect.poll(() => request.failure()?.errorText ?? null).not.toBeNull();
});
