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
  /** Los fallos de validación del cuerpo de un PUT, vacío si es correcto. */
  rejections: string[];
}

function bodyProblems(body: Document): string[] {
  const problems: string[] = [];
  const stops = body.chapters.flatMap((chapter) => chapter.stops);
  if (body.chapters.length !== 3) problems.push(`capítulos: ${body.chapters.length}`);
  if (stops.length !== 10) problems.push(`paradas: ${stops.length}`);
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
  const server: Server = { puts: [], geocodes: [], rejections: [] };
  let trip: Record<string, unknown> | null = null;
  let version = 1;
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
      const body = request.postDataJSON() as { title: string; kind: string; visibility: string };
      trip = { ...body, id: 't1', slug: 'mi-viaje', description: null, startDate: null, featured: false, canEdit: true, createdAt: '2026-12-01T10:00:00Z' };
      return json(route, 201, summary(), { ETag: `"${version}"` });
    }
    if (path === '/trips/t1' && method === 'GET' && trip !== null) return json(route, 200, summary(), { ETag: `"${version}"` });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, document, { ETag: `"${version}"` });
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      const body = request.postDataJSON() as Document;
      server.puts.push({ ifMatch: request.headers()['if-match'], body });
      const problems = bodyProblems(body);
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

const stopGroup = (page: Page) => page.getByRole('group', { name: /^Parada \d+$/ });
const chapterItem = (page: Page, n: number) => page.getByRole('listitem', { name: `Capítulo ${n}`, exact: true });

async function addChapter(page: Page, n: number, title: string): Promise<void> {
  await page.getByRole('button', { name: 'Añadir capítulo' }).click();
  await chapterItem(page, n).getByLabel('Título del capítulo').fill(title);
}

/** Rellena lo que no sale de la búsqueda ni del clic: nombre, título, país, días y modo de llegada. */
async function fillStop(page: Page, fields: { name?: string; title: string; country?: string; day: number; dayEnd?: number; mode?: string }): Promise<void> {
  const group = stopGroup(page);
  if (fields.name !== undefined) await group.getByLabel('Nombre', { exact: true }).fill(fields.name);
  await group.getByLabel('Título', { exact: true }).fill(fields.title);
  if (fields.country !== undefined) await group.getByLabel(/^País/).fill(fields.country);
  await group.getByLabel('Día de inicio').fill(String(fields.day));
  if (fields.dayEnd !== undefined) await group.getByLabel('Día de fin (opcional)').fill(String(fields.dayEnd));
  if (fields.mode !== undefined) await group.getByLabel('Llegada en').selectOption(fields.mode);
}

async function addStopBySearch(page: Page, chapter: number, place: Place, fields: Parameters<typeof fillStop>[1]): Promise<void> {
  await chapterItem(page, chapter).getByRole('button', { name: 'Añadir parada' }).click();
  const group = stopGroup(page);
  await group.getByLabel('Buscar lugar').fill(place.name);
  await page.getByRole('option', { name: new RegExp(place.name) }).click();
  // La búsqueda pone las coordenadas tal cual vienen de la API ([lng, lat]).
  await expect(group.getByLabel(/^Longitud/)).toHaveValue(String(place.coords[0]));
  await expect(group.getByLabel(/^Latitud/)).toHaveValue(String(place.coords[1]));
  await expect(group.getByLabel('Nombre', { exact: true })).toHaveValue(place.name);
  await fillStop(page, fields);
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
  await page.getByLabel('Título', { exact: true }).fill('Vuelta a Islandia');
  await page.getByRole('button', { name: 'Crear viaje' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/editar$/);
  await expect(page.getByRole('heading', { name: /^Empieza/ })).toBeVisible();

  // 2. Capítulo 1: tres paradas colocadas con un clic en el mapa.
  await addChapter(page, 1, 'Llegada');
  const spots: [number, number][] = [[260, 200], [420, 260], [330, 380]];
  const placed: [string, string][] = [];
  const first = [
    { name: 'Keflavik', title: 'Aeropuerto de Keflavik', country: 'IS', day: 1 },
    { name: 'Reikiavik', title: 'Reikiavik', day: 1, mode: 'car' },
    { name: 'Thingvellir', title: 'Parque nacional de Thingvellir', day: 2, mode: 'car' },
  ];
  for (const [i, fields] of first.entries()) {
    await chapterItem(page, 1).getByRole('button', { name: 'Añadir parada' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Haz clic en el mapa para colocar la parada' })).toBeVisible();
    const spot = spots[i];
    if (spot === undefined) throw new Error('faltan posiciones de clic');
    const [lng, lat] = await placeByClick(page, ...spot);
    placed.push([lng, lat]);
    await expect(page.getByRole('status').filter({ hasText: 'Haz clic en el mapa para colocar la parada' })).toHaveCount(0);
    await fillStop(page, fields);
  }
  // Tres clics en sitios distintos del canvas dan tres pares de coordenadas distintos.
  expect(new Set(placed.map((p) => p.join(','))).size).toBe(3);
  expect(placed.every(([lng, lat]) => Number.isFinite(Number(lng)) && Number.isFinite(Number(lat)))).toBe(true);

  // 3. Capítulo 2: cuatro paradas con el buscador, con un tramo de varios días.
  await addChapter(page, 2, 'Costa sur');
  const [selfoss, vik, klaustur, hofn] = PLACES;
  if (selfoss === undefined || vik === undefined || klaustur === undefined || hofn === undefined) throw new Error('faltan lugares');
  await addStopBySearch(page, 2, selfoss, { title: 'Selfoss', day: 2, mode: 'car' });
  await addStopBySearch(page, 2, vik, { title: 'Playa negra de Vik', day: 3, mode: 'car' });
  await addStopBySearch(page, 2, klaustur, { title: 'Kirkjubaejarklaustur', day: 4, dayEnd: 5, mode: 'bus' });
  await addStopBySearch(page, 2, hofn, { title: 'Laguna de Jokulsarlon', day: 5, mode: 'car' });

  // 4. Capítulo 3: tres paradas más con el buscador.
  await addChapter(page, 3, 'Este y norte');
  const [egilsstadir, akureyri, myvatn] = PLACES.slice(4);
  if (egilsstadir === undefined || akureyri === undefined || myvatn === undefined) throw new Error('faltan lugares');
  await addStopBySearch(page, 3, egilsstadir, { title: 'Egilsstadir', day: 6, mode: 'car' });
  await addStopBySearch(page, 3, akureyri, { title: 'Akureyri', day: 7, mode: 'plane' });
  await addStopBySearch(page, 3, myvatn, { title: 'Lago Myvatn', day: 8, mode: 'car' });
  expect(server.geocodes).toHaveLength(7);

  // 5. Guardar: el PUT lleva If-Match de la versión cargada y el documento completo.
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
  expect(server.rejections).toEqual([]);
  expect(server.puts).toHaveLength(1);
  expect(server.puts[0]?.ifMatch).toBe('"1"');
  const saved = server.puts[0]?.body;
  expect(saved?.chapters.map((c) => c.title)).toEqual(['Llegada', 'Costa sur', 'Este y norte']);
  expect(saved?.chapters.map((c) => c.stops.length)).toEqual([3, 4, 3]);
  expect(saved?.chapters[0]?.stops.map((s) => s.coords)).toEqual(placed.map(([lng, lat]) => [Number(lng), Number(lat)]));
  expect(saved?.chapters[1]?.stops[2]).toMatchObject({ dayStart: 4, dayEnd: 5, arrivalMode: 'bus' });

  // 6. «Ver en el visor»: lo guardado es lo que devuelven los GET.
  await page.getByRole('link', { name: 'Ver en el visor' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/t1\/ver$/);
  await expect(page.getByRole('heading', { name: 'Vuelta a Islandia', level: 1 })).toBeVisible();
  // Sin `?stop=` abre la portada, como lo verá cualquiera.
  await page.getByRole('button', { name: 'Empezar el viaje' }).click();
  const timeline = page.getByRole('region', { name: 'Línea de tiempo del viaje' });
  const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
  // El capítulo abierto es el primero; los otros dos están colapsados en la timeline.
  await expect(timeline.getByText('Llegada')).toBeVisible();
  await expect(timeline.getByRole('button', { name: 'Ir al capítulo Costa sur' })).toBeVisible();
  await expect(timeline.getByRole('button', { name: 'Ir al capítulo Este y norte' })).toBeVisible();

  // Recorrer con la flecha las 10 paradas, en orden, y comprobar que la 10 es la última.
  const titles = (saved?.chapters ?? []).flatMap((c) => c.stops.map((s) => s.title));
  expect(titles).toHaveLength(10);
  for (const [i, title] of titles.entries()) {
    await expect(panel).toContainText(title);
    if (i < titles.length - 1) await page.keyboard.press('ArrowRight');
  }
  await expect(page).toHaveURL(/\?stop=myvatn$/);
  await page.keyboard.press('ArrowRight');
  await expect(panel).toContainText('Lago Myvatn');
  await expect(timeline.getByText('Este y norte')).toBeVisible();
});
