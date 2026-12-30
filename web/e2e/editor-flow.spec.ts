import { test as base, expect, type Page, type Route } from '@playwright/test';

/**
 * El criterio de hecho de M2 de punta a punta: desde «Mis viajes», crear un
 * viaje, abrir el editor, montar 3 capítulos y 10 paradas sin tocar JSON
 * (unas con el buscador de lugares, otras con un clic en el mapa), guardar y
 * ver el resultado en el visor. La API simulada tiene estado: lo que guarda
 * el PUT es lo que devuelven los GET siguientes.
 */

interface Place {
  name: string;
  country: string;
  coords: [number, number];
}

const PLACES: Place[] = [
  { name: 'Selfoss', country: 'IS', coords: [-21.0, 63.93] },
  { name: 'Vik', country: 'IS', coords: [-19.01, 63.42] },
  { name: 'Kirkjubaejarklaustur', country: 'IS', coords: [-18.06, 63.79] },
  { name: 'Hofn', country: 'IS', coords: [-15.21, 64.25] },
  { name: 'Egilsstadir', country: 'IS', coords: [-14.39, 65.27] },
  { name: 'Akureyri', country: 'IS', coords: [-18.09, 65.69] },
  { name: 'Myvatn', country: 'IS', coords: [-16.99, 65.6] },
];

interface Stop {
  id: string;
  slug: string;
  name: string;
  title: string;
  country: string;
  coords: number[];
  dayStart: number;
  dayEnd: number | null;
  body: string;
  arrivalMode: string | null;
  arrivalVia: unknown[];
  photos: unknown[];
}
interface Chapter {
  /** Los capítulos nuevos llegan sin id: lo asigna el servidor. */
  id?: string | null;
  title: string;
  subtitle: string | null;
  color: string;
  stops: Stop[];
}
interface Document {
  chapters: Chapter[];
}

interface Server {
  puts: { ifMatch: string | undefined; body: Document }[];
  geocodes: string[];
  /** Cuántos viajes se han creado. */
  created: number;
  /** Mientras no se resuelva, los PUT no contestan. */
  hold?: Promise<void>;
  /** Los fallos de validación del cuerpo de un PUT, vacío si es correcto. */
  rejections: string[];
}

function bodyProblems(body: Document): string[] {
  const problems: string[] = [];
  const stops = body.chapters.flatMap((chapter) => chapter.stops);
  const slugs = new Set(stops.map((stop) => stop.slug));
  if (slugs.size !== stops.length || stops.some((stop) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(stop.slug))) {
    problems.push('slugs repetidos o con formato no válido');
  }
  for (const stop of stops) {
    const [lng, lat] = stop.coords;
    if (stop.coords.length !== 2 || typeof lng !== 'number' || typeof lat !== 'number' || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
      problems.push(`coords no numéricas en ${stop.name}: ${JSON.stringify(stop.coords)}`);
    }
    if (stop.name === '' || stop.title === '' || !/^[A-Z]{2}$/.test(stop.country)) problems.push(`datos incompletos en ${stop.name}`);
  }
  if (stops[0]?.arrivalMode !== null || stops.slice(1).some((stop) => stop.arrivalMode === null)) {
    problems.push('modos de llegada incorrectos');
  }
  return problems;
}

async function mockApi(page: Page): Promise<Server> {
  const server: Server = { puts: [], geocodes: [], created: 0, rejections: [] };
  let trip: Record<string, unknown> | null = null;
  // Un viaje recién creado tiene la versión 0.
  let version = 0;
  let nextChapter = 1;
  let document: Document = { chapters: [] };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });
  const summary = () => ({
    ...trip,
    version,
    stopCount: document.chapters.flatMap((chapter) => chapter.stops).length,
    updatedAt: '2026-12-01T10:00:00Z',
  });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips' && method === 'GET') {
      const items = trip === null ? [] : [summary()];
      return json(route, 200, { items, page: 0, size: 100, totalItems: items.length });
    }
    if (path === '/trips' && method === 'POST') {
      const body = request.postDataJSON() as { title: string; visibility: string };
      server.created += 1;
      version = 0;
      trip = { ...body, idea: false, id: 't1', slug: 'mi-viaje', description: null, startDate: null, featured: false, canEdit: true, createdAt: '2026-12-01T10:00:00Z' };
      return json(route, 201, summary(), { ETag: `"${version}"` });
    }
    if (path === '/trips/t1' && method === 'PATCH' && trip !== null) {
      if (request.headers()['if-match'] !== `"${version}"`) {
        server.rejections.push(`If-Match viejo: ${request.headers()['if-match']}`);
        return json(route, 412, { status: 412, title: 'Versión antigua' });
      }
      trip = { ...trip, ...(request.postDataJSON() as Record<string, unknown>) };
      version += 1;
      return json(route, 200, summary(), { ETag: `"${version}"` });
    }
    if (path === '/trips/t1' && method === 'GET' && trip !== null) return json(route, 200, summary(), { ETag: `"${version}"` });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, document, { ETag: `"${version}"` });
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      const body = request.postDataJSON() as Document;
      server.puts.push({ ifMatch: request.headers()['if-match'], body });
      await server.hold;
      const problems = bodyProblems(body);
      if (request.headers()['if-match'] !== `"${version}"`) problems.push(`If-Match viejo: ${request.headers()['if-match']}`);
      server.rejections.push(...problems);
      if (problems.length > 0) return json(route, 400, { status: 400, title: 'Petición no válida', detail: problems.join('; ') });
      version += 1;
      document = { chapters: body.chapters.map((chapter) => ({ ...chapter, id: chapter.id ?? `c${nextChapter++}` })) };
      return json(route, 200, document, { ETag: `"${version}"` });
    }
    if (path === '/geocode') {
      const q = url.searchParams.get('q') ?? '';
      server.geocodes.push(q);
      const found = PLACES.filter((place) => place.name.toLowerCase().includes(q.toLowerCase()));
      return json(route, 200, found.map((place) => ({ name: place.name, displayName: `${place.name}, Islandia`, country: place.country, coords: place.coords })));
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

const title = (page: Page) => page.getByRole('textbox', { name: 'Título del viaje' });
const stopGroup = (page: Page) => page.getByRole('group', { name: /^Parada \d+$/ });
const search = (page: Page) => page.getByRole('combobox', { name: /^(Primera|Siguiente) parada/ });
const stopRow = (page: Page, n: number) => page.getByRole('list', { name: 'Paradas' }).getByRole('button', { name: new RegExp(`^${n} `) });

/** Desde «Opciones del viaje», empieza un capítulo en una parada y le pone nombre. */
async function startChapter(page: Page, n: number, from: string, title: string): Promise<void> {
  await page.getByLabel(/empieza uno en|Empezar otro capítulo en/).selectOption({ label: from });
  await page.getByRole('button', { name: 'Crear capítulo' }).click();
  const field = page.getByRole('group', { name: `Capítulo ${n}` }).getByLabel('Título del capítulo');
  await expect(field).toBeFocused();
  await field.fill(title);
}

/** Lo que se cambia con la parada abierta; `title`, solo si no es el nombre. */
async function fillStop(page: Page, fields: { name?: string; title?: string; country?: string; dayEnd?: number; mode?: string }): Promise<void> {
  const group = stopGroup(page);
  const more = group.getByRole('button', { name: 'Más opciones' });
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  if (fields.name !== undefined) await group.getByLabel('Nombre que se ve').fill(fields.name);
  if (fields.title !== undefined) await group.getByLabel('Título del relato').fill(fields.title);
  if (fields.country !== undefined) await group.getByLabel(/^País/).fill(fields.country);
  if (fields.dayEnd !== undefined) await group.getByLabel(/^Último día/).fill(String(fields.dayEnd));
  if (fields.mode !== undefined) await group.getByLabel('Llegada en').selectOption(fields.mode);
}

async function nextDay(page: Page, day: number): Promise<void> {
  await page.getByRole('button', { name: `Pasar al día ${day}` }).click();
  await expect(search(page)).toHaveAccessibleName(`Siguiente parada, día ${day}`);
}

async function addStopBySearch(page: Page, n: number, place: Place): Promise<void> {
  await search(page).fill(place.name);
  await page.getByRole('option', { name: new RegExp(place.name) }).click();
  await expect(stopRow(page, n)).toContainText(place.name);
  await expect(search(page)).toBeFocused();
}

/**
 * Coloca la parada seleccionada con un clic en el canvas. El mapa ignora los
 * clics hasta que carga su estilo (viene de un CDN), así que se reintenta
 * hasta que las coordenadas aparecen.
 */
async function placeByClick(page: Page, x: number, y: number): Promise<[string, string]> {
  const group = stopGroup(page);
  const canvas = page.locator('[data-testid="editor-map-slot"] canvas.maplibregl-canvas');
  const lon = group.getByLabel(/^Longitud/);
  await expect(page.locator('[data-testid="editor-map-slot"]').getByRole('link', { name: /Esri|CARTO|OpenStreetMap/i }).first()).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('el mapa no tiene caja');
    // Clic con el ratón en coordenadas de página: no espera a que el canvas esté «estable».
    await page.mouse.click(box.x + x, box.y + y);
    await expect(lon).not.toHaveValue('', { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  return [await lon.inputValue(), await group.getByLabel(/^Latitud/).inputValue()];
}

test('M2: de «Mis viajes» a un viaje de 3 capítulos y 10 paradas visto en el visor, sin tocar JSON', async ({ page }) => {
  test.skip(test.info().project.name !== 'escritorio', 'El flujo del editor se prueba en escritorio.');
  test.setTimeout(180_000);
  const server = await mockApi(page);

  // 1. Crear el viaje desde «Mis viajes».
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  await page.getByRole('button', { name: 'Crear mi primer viaje' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  await expect(search(page)).toHaveAccessibleName('Primera parada');
  await title(page).fill('Vuelta a Islandia');

  // 2. Tres paradas que el buscador no encuentra, colocadas con un clic en el mapa.
  const spots: [number, number][] = [[260, 200], [420, 260], [330, 380]];
  const placed: [string, string][] = [];
  const first = [
    { name: 'Keflavik', title: 'Aeropuerto de Keflavik', country: 'IS', day: 1 },
    { name: 'Reikiavik', country: 'IS', day: 1 },
    { name: 'Thingvellir', title: 'Parque nacional de Thingvellir', country: 'IS', day: 2 },
  ];
  const hint = page.getByRole('status').filter({ hasText: 'Toca el mapa para colocar la parada' });
  for (const [i, { name, day, ...fields }] of first.entries()) {
    if (day === 2) await nextDay(page, 2);
    await search(page).fill(name);
    await page.getByRole('button', { name: `Colocar «${name}» en el mapa` }).click();
    await expect(search(page)).toHaveValue('');
    await expect(hint).toBeVisible();
    const spot = spots[i];
    if (spot === undefined) throw new Error('faltan posiciones de clic');
    const [lng, lat] = await placeByClick(page, ...spot);
    placed.push([lng, lat]);
    await expect(hint).toHaveCount(0);
    await expect(stopGroup(page).getByLabel('Nombre que se ve')).toHaveValue(name);
    await fillStop(page, fields);
  }
  // Tres clics en sitios distintos del canvas dan tres pares de coordenadas distintos.
  expect(new Set(placed.map((p) => p.join(','))).size).toBe(3);
  expect(placed.every(([lng, lat]) => Number.isFinite(Number(lng)) && Number.isFinite(Number(lat)))).toBe(true);

  // 3. Las otras siete, con el buscador y sin salir de él.
  const daysOf = [2, 3, 4, 5, 6, 7, 8];
  const before = server.geocodes.length;
  let day = 2;
  for (const [i, place] of PLACES.entries()) {
    const next = daysOf[i] ?? day;
    if (next !== day) await nextDay(page, next);
    day = next;
    await addStopBySearch(page, i + 4, place);
  }
  expect(server.geocodes.slice(before)).toHaveLength(7);
  // La búsqueda pone el país y las coordenadas tal cual vienen de la API ([lng, lat]).
  for (const [n, fields] of [
    [5, { title: 'Playa negra de Vik' }],
    [6, { dayEnd: 5, mode: 'bus' }],
    [7, { title: 'Laguna de Jokulsarlon' }],
    [9, { mode: 'plane' }],
    [10, { title: 'Lago Myvatn', mode: 'car' }],
  ] as const) {
    await stopRow(page, n).click();
    await fillStop(page, fields);
  }

  // 4. Tres capítulos, desde «Opciones del viaje».
  await page.getByRole('button', { name: 'Opciones del viaje' }).click();
  await startChapter(page, 2, '4. Selfoss', 'Costa sur');
  await startChapter(page, 3, '8. Egilsstadir', 'Este y norte');
  const chapterOne = page.getByRole('region', { name: /^Capítulo 1/ });
  await chapterOne.getByRole('button', { name: 'Capítulo 1', exact: true }).click();
  await chapterOne.getByLabel('Título del capítulo').fill('Llegada');

  // 5. Se ha ido guardando solo: cada PUT era coherente y con su versión, y el último lleva el documento completo.
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
  expect(server.rejections).toEqual([]);
  expect(server.puts[0]?.ifMatch).toBe('"1"');
  const saved = server.puts.at(-1)?.body;
  expect(saved?.chapters.map((c) => c.title)).toEqual(['Llegada', 'Costa sur', 'Este y norte']);
  expect(saved?.chapters.map((c) => c.stops.length)).toEqual([3, 4, 3]);
  expect(saved?.chapters[0]?.stops.map((s) => s.coords)).toEqual(placed.map(([lng, lat]) => [Number(lng), Number(lat)]));
  expect(saved?.chapters.flatMap((c) => c.stops).slice(3).map((s) => [s.name, s.country, s.coords])).toEqual(PLACES.map((p) => [p.name, p.country, p.coords]));
  expect(saved?.chapters[1]?.stops[2]).toMatchObject({ dayStart: 4, dayEnd: 5, arrivalMode: 'bus' });

  // 6. «Ver en el visor»: lo guardado es lo que devuelven los GET.
  await page.getByRole('link', { name: 'Ver en el visor' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/ver$/);
  await expect(page.getByRole('heading', { name: 'Vuelta a Islandia', level: 1 })).toBeVisible();
  // Sin `?stop=` abre la portada, como lo verá cualquiera.
  await page.getByRole('button', { name: 'Empezar el viaje' }).click();
  const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
  // Los ocho días del viaje, en chips sobre el mapa.
  const days = page.getByRole('navigation', { name: 'Días del viaje' });
  await expect(days.getByRole('button', { name: 'Día 1' })).toHaveAttribute('aria-pressed', 'true');
  await expect(days.getByRole('button', { name: 'Día 8' })).toBeVisible();

  // Recorrer con la flecha las 10 paradas, en orden, y comprobar que la 10 es la última.
  const titles = (saved?.chapters ?? []).flatMap((c) => c.stops.map((s) => s.title));
  expect(titles).toHaveLength(10);
  for (const [i, title] of titles.entries()) {
    await expect(panel).toContainText(title);
    if (i < titles.length - 1) await page.keyboard.press('ArrowRight');
  }
  await expect(page).toHaveURL(/\?stop=myvatn$/);
  // Una más abre el final del viaje; sin movimiento sale terminado y Esc vuelve.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'Aquí termina Vuelta a Islandia' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toContainText('Lago Myvatn');
  await expect(days.getByRole('button', { name: 'Día 8' })).toHaveAttribute('aria-pressed', 'true');
});

test('un viaje recién creado sigue ahí al recargar, sin pulsar nada para guardarlo', async ({ page }) => {
  test.skip(test.info().project.name !== 'escritorio', 'El flujo del editor se prueba en escritorio.');
  const server = await mockApi(page);
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Crear mi primer viaje' }).click();
  await title(page).fill('Vuelta a Islandia');
  const [first, second] = PLACES;
  if (first === undefined || second === undefined) throw new Error('faltan lugares');
  await addStopBySearch(page, 1, first);
  await nextDay(page, 2);
  await addStopBySearch(page, 2, second);
  await stopRow(page, 2).click();
  await page.getByLabel('Qué pasó aquí').fill('Llovió todo el día.');
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
  expect(server.rejections).toEqual([]);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Vuelta a Islandia', level: 1 })).toBeVisible();
  await expect(stopRow(page, 1)).toContainText(first.name);
  await stopRow(page, 2).click();
  await expect(stopGroup(page).getByLabel('Qué pasó aquí')).toHaveValue('Llovió todo el día.');
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Día 1', 'Día 2']);
});

test('«Nuevo viaje» abre el editor vacío, lo escrito sigue al recargar y sin tocar nada no crea otro', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Crear mi primer viaje' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  await expect(title(page)).toHaveValue('');
  await expect(title(page)).toHaveAttribute('placeholder', '¿Adónde fuisteis?');
  await expect(page.getByRole('banner').getByRole('heading', { level: 1 })).toHaveText('Nuevo viaje');
  await expect(page.getByText('Falta algo por completar')).toHaveCount(0);

  // Sin tocar nada no sale en la lista, y volver a pulsar abre el mismo.
  await page.goto('/mis-viajes');
  await expect(page.getByRole('listitem').filter({ hasText: 'Viaje sin título' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  await page.getByRole('button', { name: 'Crear mi primer viaje' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  expect(server.created).toBe(1);

  const [place] = PLACES;
  if (place === undefined) throw new Error('faltan lugares');
  await title(page).fill('Vuelta a Islandia');
  await addStopBySearch(page, 1, place);
  await expect.poll(() => server.puts.length).toBeGreaterThan(0);
  await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toHaveCount(1);
  expect(server.rejections).toEqual([]);

  await page.reload();
  await expect(title(page)).toHaveValue('Vuelta a Islandia');
  await expect(stopRow(page, 1)).toContainText(place.name);
  await page.goto('/mis-viajes');
  await expect(page.getByRole('listitem').filter({ hasText: 'Vuelta a Islandia' })).toBeVisible();
  expect(server.created).toBe(1);
});

/** La cabecera del visor: en el móvil, «Nuevo viaje» está en el menú de la cuenta. */
async function pressNewTrip(page: Page) {
  const banner = page.getByRole('banner');
  if (test.info().project.name === 'movil') {
    await banner.getByRole('button', { name: /cuenta/i }).click();
    await page.getByRole('menuitem', { name: 'Nuevo viaje' }).click();
  } else await banner.getByRole('link', { name: 'Nuevo viaje' }).click();
}

test('«Nuevo viaje» dentro de un viaje sin estrenar vuelve a él con el foco en el buscador', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto('/mis-viajes?nuevo=1');
  await expect(title(page)).toHaveValue('');
  await page.getByRole('banner').getByRole('link', { name: 'Ver en el visor' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/ver$/);
  await pressNewTrip(page);
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  await expect(page.getByRole('combobox', { name: 'Primera parada' })).toBeFocused();
  expect(server.created).toBe(1);
});

test('«Nuevo viaje» con algo escrito y sin guardar lo guarda y crea otro', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto('/mis-viajes?nuevo=1');
  await title(page).fill('Vuelta a Islandia');
  // Sin esperar al guardado automático: salir lo guarda antes.
  await page.getByRole('banner').getByRole('link', { name: 'Ver en el visor' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/ver$/);
  await pressNewTrip(page);
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  await expect(title(page)).toHaveValue('');
  expect(server.created).toBe(2);
  expect(server.rejections).toEqual([]);
});

test('salir con el guardado tardando lo dice, y sale en cuanto termina', async ({ page }) => {
  test.skip(test.info().project.name !== 'escritorio', 'El flujo del editor se prueba en escritorio.');
  const server = await mockApi(page);
  let release = () => {};
  server.hold = new Promise<void>((resolve) => (release = resolve));
  await page.goto('/mis-viajes?nuevo=1');
  const [place] = PLACES;
  if (place === undefined) throw new Error('faltan lugares');
  await addStopBySearch(page, 1, place);
  await page.getByRole('banner').getByRole('link', { name: 'Mis viajes' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Guardando tus cambios' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  release();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await expect(dialog).toHaveCount(0);
  expect(server.rejections).toEqual([]);
});
