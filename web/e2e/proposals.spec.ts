import { test as base, expect, type Page, type Route } from '@playwright/test';

const stop = (id: string, name: string, extra: object = {}) => ({
  id, slug: id, name, title: name, country: 'IS', coords: [-21.94, 64.15], dayStart: 1, dayEnd: null, body: '', arrivalMode: null, arrivalVia: [], photos: [], ...extra,
});

const ITINERARY = { chapters: [{ id: 'c1', title: 'Llegada', subtitle: null, color: '#c2410c', stops: [stop('s1', 'Reikiavik')] }] };

const TRIP = {
  id: 't1', slug: 'islandia', title: 'Islandia', description: null, idea: false, visibility: 'PRIVATE', startDate: null,
  featured: false, version: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', canEdit: true,
};

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}000000${String(i).padStart(2, '0')}-0000-4000-8000-000000000000`);

const proposal = (id: string, name: string | null, photos: number) => ({
  id, position: 0, lat: 46.589, lng: 12.255, name, country: 'IT', firstTakenAt: '2027-06-14T09:40:00', lastTakenAt: '2027-06-14T11:05:00',
  photoIds: ids(id.replace(/\W/g, '').slice(0, 1) || 'a', photos), status: 'PENDING',
});

type Reply = 'ok' | 'conflict' | 'stale' | 'invalid' | 'badcountry';

interface Server {
  version: number;
  /** Los nombres de las paradas de cada PUT. */
  puts: string[][];
  requests: number;
  /** Cuántos GET devuelven PENDING antes de pasar a READY. */
  pendingGets: number;
  statuses: Record<string, string>;
  accepts: { ifMatch: string | undefined; id: string; body: unknown }[];
  discards: string[];
  uploads: number;
  acceptReplies: Reply[];
  /** Se ha pedido el análisis alguna vez: antes, el GET es 404. */
  analysed: boolean;
}

const PROPOSALS = [proposal('pa', 'Lago di Misurina', 14), proposal('pb', 'Passo Giau', 63), proposal('pc', null, 5)];

async function mockApi(page: Page, options: { analysed?: boolean; acceptReplies?: Reply[]; pendingGets?: number; itinerary?: typeof ITINERARY } = {}): Promise<Server> {
  const server: Server = {
    version: 1, puts: [], requests: 0, pendingGets: options.pendingGets ?? 1, statuses: {}, accepts: [], discards: [], uploads: 0,
    acceptReplies: options.acceptReplies ?? [], analysed: options.analysed ?? false,
  };
  let document = structuredClone(options.itinerary ?? ITINERARY) as { chapters: { stops: { name: string }[] }[] };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });
  const batch = (status: string) => ({
    id: 'b1', createdAt: '2027-06-20T10:00:00Z', status, photosNoise: 0, photosWithoutGps: 0,
    proposals: status === 'PENDING' && server.requests === 1 ? [] : PROPOSALS.map((p) => ({ ...p, status: server.statuses[p.id] ?? 'PENDING' })),
  });

  await page.route('**/media/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACw=', 'base64') }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, { ...TRIP, version: server.version }, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/geometry') return json(route, 200, { type: 'FeatureCollection', features: [] });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, document, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      document = request.postDataJSON() as typeof document;
      server.puts.push(document.chapters.flatMap((chapter) => chapter.stops.map((s) => s.name)));
      server.version += 1;
      return json(route, 200, document, { ETag: `"${server.version}"` });
    }
    if (path === '/trips/t1/photos' && method === 'POST') {
      server.uploads += 1;
      return json(route, 201, { src: `/media/${ids('f', server.uploads).at(-1)}/large`, width: 1600, height: 1200 });
    }
    if (path === '/trips/t1/stop-proposals' && method === 'POST') {
      server.analysed = true;
      server.requests += 1;
      return json(route, 202, batch('PENDING'));
    }
    if (path === '/trips/t1/stop-proposals' && method === 'GET') {
      if (!server.analysed) return json(route, 404, { status: 404, title: 'Not Found' });
      if (server.pendingGets > 0 && server.requests > 0) {
        server.pendingGets -= 1;
        return json(route, 200, batch('PENDING'));
      }
      return json(route, 200, batch('READY'));
    }
    const decision = /^\/trips\/t1\/stop-proposals\/(\w+)\/(accept|discard)$/.exec(path);
    if (decision?.[1] !== undefined && method === 'POST') {
      const id = decision[1];
      if (decision[2] === 'discard') {
        server.discards.push(id);
        server.statuses[id] = 'DISCARDED';
        return route.fulfill({ status: 204 });
      }
      server.accepts.push({ ifMatch: request.headers()['if-match'], id, body: request.postDataJSON() as unknown });
      const reply = server.acceptReplies.shift() ?? 'ok';
      if (reply === 'conflict') {
        server.version += 1;
        document.chapters[0]?.stops.push(stop('otra', 'Parada de otra pestaña', { arrivalMode: 'car' }));
        return json(route, 412, { status: 412, title: 'Precondition Failed' });
      }
      if (reply === 'stale') {
        server.statuses[id] = 'DISCARDED';
        return json(route, 409, { status: 409, title: 'Conflict' });
      }
      if (reply === 'badcountry') {
        return json(route, 422, { status: 422, title: 'No válido', errors: [{ pointer: '/country', message: 'El país no es un código válido.' }] });
      }
      if (reply === 'invalid') {
        return json(route, 422, { status: 422, title: 'No válido', errors: [{ pointer: '/name', message: 'Ese nombre no se admite.' }, { pointer: '/country', message: 'Falta el país.' }] });
      }
      const name = PROPOSALS.find((p) => p.id === id)?.name ?? 'Parada sin nombre';
      // Como la API: sin capítulos, crea «Capítulo 1», y la primera parada no tiene llegada.
      if (document.chapters.length === 0) document.chapters.push({ id: 'c-nuevo', title: 'Capítulo 1', subtitle: null, color: '#c2410c', stops: [] } as never);
      const first = document.chapters.every((chapter) => chapter.stops.length === 0);
      document.chapters.at(-1)?.stops.push(stop('nueva-' + id, name, { arrivalMode: first ? null : 'car', coords: [12.255, 46.589] }));
      server.version += 1;
      server.statuses[id] = 'ACCEPTED';
      return json(route, 200, { stopId: 'nueva-' + id, itinerary: document }, { ETag: `"${server.version}"` });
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

const panel = (page: Page) => page.getByRole('complementary', { name: 'Propuestas' });

async function openPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Más acciones', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Crear paradas desde fotos' }).click();
}

async function renameReikiavik(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Reikiavik/ }).click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('group', { name: /^Parada \d$/ }).getByLabel('Nombre que se ve').fill('Reykjavik');
}

async function open(page: Page): Promise<void> {
  await page.goto('/mis-viajes/t1/editar');
  await openPanel(page);
}

test.describe('propuestas de paradas', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo se prueba en escritorio; el móvil, en su bloque.');

  test('sin análisis ofrece lanzarlo, enseña «en curso» y luego las propuestas con fotos y aviso de más de 50', async ({ page }) => {
    const server = await mockApi(page);
    await open(page);
    await expect(panel(page).getByRole('button', { name: 'Analizar las fotos' })).toBeVisible();
    await panel(page).getByRole('button', { name: 'Analizar las fotos' }).click();
    await expect(panel(page).getByText('Analizando las fotos')).toBeVisible();
    await expect(panel(page).getByRole('article')).toHaveCount(3);
    expect(server.requests).toBe(1);
    await expect(panel(page).getByText('3 por revisar')).toBeVisible();

    const giau = panel(page).getByRole('article', { name: 'Passo Giau' });
    await expect(giau.getByText('63 fotos')).toBeVisible();
    await expect(giau.getByText('14 jun 2027 · 09:40–11:05')).toBeVisible();
    await expect(giau.getByRole('status')).toHaveText('Solo entran 50 fotos en la parada; las otras 13 se quedan sin usar.');
    await expect(giau.locator('img')).toHaveAttribute('src', /^\/media\/.+\/thumb$/);
    await expect(panel(page).getByRole('article', { name: 'Lago di Misurina' }).getByRole('status')).toHaveCount(0);
    await expect(panel(page).getByRole('article', { name: 'Lugar sin nombre' })).toBeVisible();
  });

  test('aceptar usa If-Match, mete la parada en el editor y deja guardar sin recargar', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar Lago di Misurina' }).click();
    await expect(page.getByRole('button', { name: /^2 Lago di Misurina/ })).toBeVisible();
    await expect(panel(page).getByRole('article')).toHaveCount(2);
    expect(server.accepts).toHaveLength(1);
    expect(server.accepts[0]?.ifMatch).toBe('"1"');
    await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
    expect(server.puts).toEqual([]);

    // El ETag nuevo vale para el siguiente.
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article')).toHaveCount(1);
    expect(server.accepts[1]?.ifMatch).toBe('"2"');
  });

  test('«Aceptar» guarda antes lo pendiente y usa la versión que deja', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await renameReikiavik(page);
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.puts).toEqual([['Reykjavik']]);
    expect(server.accepts.map((a) => a.ifMatch)).toEqual(['"2"']);
    await expect(page.getByRole('button', { name: /^1 Reykjavik/ })).toBeVisible();
  });

  test('descartar la quita de la lista', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await panel(page).getByRole('button', { name: 'Descartar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.discards).toEqual(['pb']);
  });

  test('un 412 pide recargar el itinerario y no ofrece sobrescribir', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['conflict'] });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'La ruta ha cambiado' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Sobrescribir/ })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Recargar la ruta' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^2 Parada de otra pestaña/ })).toBeVisible();
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(page.getByRole('button', { name: /^3 Passo Giau/ })).toBeVisible();
    expect(server.accepts.map((a) => a.ifMatch)).toEqual(['"1"', '"2"']);
  });

  test('un 409 refresca la lista con un aviso', async ({ page }) => {
    await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['stale'] });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByText('Esa propuesta ya no está disponible')).toBeVisible();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
  });

  test('un 422 deja los errores en la tarjeta', async ({ page }) => {
    await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['invalid'] });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    const card = panel(page).getByRole('article', { name: 'Passo Giau' });
    await expect(card.getByRole('alert').filter({ hasText: 'Falta el país.' })).toBeVisible();
  });
});

test.describe('viaje vacío y cambios a medias', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo en escritorio.');

  test('en un viaje vacío se suben las fotos, se analizan y se aceptan sin duplicar el capítulo', async ({ page }) => {
    const server = await mockApi(page, { pendingGets: 0, itinerary: { chapters: [] } });
    await open(page);
    await panel(page).getByLabel('Subir fotos').setInputFiles(
      ['uno.jpg', 'dos.jpg'].map((name) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from('foto') })),
    );
    await expect(panel(page).getByRole('status').filter({ hasText: 'Has subido 2 fotos. Ya puedes analizarlas.' })).toBeVisible();
    expect(server.uploads).toBe(2);
    await panel(page).getByRole('button', { name: 'Analizar las fotos' }).click();
    await panel(page).getByRole('button', { name: 'Aceptar las 3' }).click();
    await expect(panel(page).getByRole('article')).toHaveCount(0);
    expect(server.accepts.map((a) => a.ifMatch)).toEqual(['"1"', '"2"', '"3"']);
    await expect(page.getByRole('button', { name: /^3 / })).toBeVisible();
    await expect(page.getByRole('button', { name: /^4 / })).toHaveCount(0);
    // Un solo capítulo, el que se crea solo: el viaje sigue sin dividir.
    await expect(page.getByRole('region', { name: /^Capítulo/ })).toHaveCount(0);
    await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
  });

  test('con un campo a medias, aceptar añade la parada y lo escrito sigue ahí', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await page.getByRole('button', { name: /Reikiavik/ }).click();
    await page.getByRole('button', { name: 'Más opciones' }).click();
    const fields = page.getByRole('group', { name: /^Parada \d$/ });
    await fields.getByLabel('Título del relato').fill('');
    await panel(page).getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.accepts).toHaveLength(1);
    await expect(page.getByRole('button', { name: /^2 Passo Giau/ })).toBeVisible();
    await page.getByRole('button', { name: /^1 Reikiavik/ }).click();
    await expect(fields.getByLabel('Título del relato')).toHaveValue('');
  });
});

test.describe('corregir antes de aceptar', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo en escritorio.');

  test('envía solo lo corregido y un 422 se pinta en su campo', async ({ page }) => {
    // El capítulo solo se elige si hay más de uno.
    const itinerary = { chapters: [...ITINERARY.chapters, { id: 'c2', title: 'Sur', subtitle: null, color: '#0f766e', stops: [stop('s2', 'Vík')] }] };
    const server = await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['invalid'], itinerary });
    await open(page);
    const card = panel(page).getByRole('article', { name: 'Passo Giau' });
    await card.getByRole('button', { name: 'Corregir Passo Giau' }).click();
    await card.getByLabel('Nombre').fill('Passo Giau alto');
    await card.getByLabel('Capítulo').selectOption('c1');
    await card.getByLabel('Primer día').fill('2');
    await card.getByRole('button', { name: 'Aceptar Passo Giau' }).click();

    await expect(card.getByLabel('Nombre')).toHaveAccessibleDescription('Ese nombre no se admite.');
    await expect(card.getByLabel('Nombre')).toHaveAttribute('aria-invalid', 'true');
    await expect(card.getByLabel('País')).toHaveAccessibleDescription('Falta el país.');
    expect(server.accepts[0]?.body).toEqual({ name: 'Passo Giau alto', chapterId: 'c1', dayStart: 2 });

    await card.getByLabel('Nombre').fill('Passo Giau');
    await card.getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.accepts[1]?.ifMatch).toBe('"1"');
  });
});

test.describe('acciones en bloque', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo en escritorio.');

  test('«Aceptar las 3» las acepta en secuencia, cada una con el ETag de la anterior', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar las 3' }).click();
    await expect(panel(page).getByRole('article')).toHaveCount(0);
    expect(server.accepts.map((a) => [a.id, a.ifMatch])).toEqual([['pa', '"1"'], ['pb', '"2"'], ['pc', '"3"']]);
    await expect(page.getByRole('button', { name: /^4 / })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('status')).toHaveText('Guardado');
    expect(server.puts).toEqual([]);
    await expect(panel(page).getByRole('button', { name: /Aceptar las/ })).toHaveCount(0);
  });

  test('si una falla se para, lo dice y deja las demás por revisar', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['ok', 'badcountry'] });
    await open(page);
    await panel(page).getByRole('button', { name: 'Aceptar las 3' }).click();
    await expect(panel(page).getByText('Se han aceptado 1 de 3 propuestas. Quedan 2 por revisar.')).toBeVisible();
    expect(server.accepts).toHaveLength(2);
    await expect(panel(page).getByRole('article')).toHaveCount(2);
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' }).getByText(/El país no es un código válido/)).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Aceptar las 2' })).toBeEnabled();
  });

  test('«Aceptar las N» guarda antes lo pendiente y encadena las versiones', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    await renameReikiavik(page);
    await panel(page).getByRole('button', { name: 'Aceptar las 3' }).click();
    await expect(panel(page).getByRole('article')).toHaveCount(0);
    expect(server.puts).toEqual([['Reykjavik']]);
    expect(server.accepts.map((a) => a.ifMatch)).toEqual(['"2"', '"3"', '"4"']);
  });

  test('«Descartar todas» pide confirmación: Cancelar y Escape no descartan, confirmar sí', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    const dialog = page.getByRole('alertdialog', { name: '¿Descartar todas las propuestas?' });
    const trigger = panel(page).getByRole('button', { name: 'Descartar todas' });

    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(server.discards).toEqual([]);
    await expect(panel(page).getByRole('article')).toHaveCount(3);

    await trigger.click();
    await dialog.getByRole('button', { name: 'Sí, descartar todas' }).click();
    await expect(panel(page).getByRole('article')).toHaveCount(0);
    expect(server.discards).toEqual(['pa', 'pb', 'pc']);
    expect(server.accepts).toHaveLength(0);
    await expect(panel(page).getByRole('heading', { name: 'Propuestas', level: 2 })).toBeFocused();
  });
});

test.describe('país al corregir', () => {
  test.skip(({ isMobile }) => isMobile, 'Solo en escritorio.');

  test('se precarga, solo viaja si cambia y un 422 en /country se pinta en su campo', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0, acceptReplies: ['badcountry'] });
    await open(page);
    const card = panel(page).getByRole('article', { name: 'Passo Giau' });
    await card.getByRole('button', { name: 'Corregir Passo Giau' }).click();
    await expect(card.getByLabel('País')).toHaveValue('IT');

    await card.getByLabel('País').fill('zz');
    await expect(card.getByLabel('País')).toHaveValue('ZZ');
    await card.getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(card.getByLabel('País')).toHaveAttribute('aria-invalid', 'true');
    await expect(card.getByLabel('País')).toHaveAccessibleDescription('El país no es un código válido.');
    await expect(card.getByRole('alert')).toHaveCount(0);
    expect(server.accepts[0]?.body).toEqual({ country: 'ZZ' });

    await card.getByLabel('País').fill('AT');
    await card.getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.accepts[1]?.body).toEqual({ country: 'AT' });
  });

  test('sin tocar el país no se envía', async ({ page }) => {
    const server = await mockApi(page, { analysed: true, pendingGets: 0 });
    await open(page);
    const card = panel(page).getByRole('article', { name: 'Passo Giau' });
    await card.getByRole('button', { name: 'Corregir Passo Giau' }).click();
    await card.getByRole('button', { name: 'Aceptar Passo Giau' }).click();
    await expect(panel(page).getByRole('article', { name: 'Passo Giau' })).toHaveCount(0);
    expect(server.accepts[0]?.body).toEqual({});
  });
});

test.describe('en móvil el panel ocupa el sitio de la lista', () => {
  for (const width of [360, 390]) {
    test(`a ${width} px: con el mapa encima, aceptar y sin desbordar`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const server = await mockApi(page, { analysed: true, pendingGets: 0 });
      await page.goto('/mis-viajes/t1/editar');
      await expect(panel(page)).toHaveCount(0);
      await openPanel(page);
      await expect(panel(page)).toBeVisible();
      // El mapa sigue a la vista, para ver los círculos de las propuestas; la lista, no.
      await expect(page.getByTestId('editor-map-slot')).toBeInViewport();
      await expect(page.getByRole('list', { name: 'Paradas' })).toBeHidden();
      await expect(panel(page).getByRole('article')).toHaveCount(3);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBe(0);
      const card = await panel(page).getByRole('article').first().boundingBox();
      expect((card?.x ?? 0) + (card?.width ?? 0)).toBeLessThanOrEqual(width);

      await panel(page).getByRole('button', { name: 'Corregir Passo Giau' }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
      await panel(page).getByRole('button', { name: 'Aceptar Lago di Misurina' }).click();
      await expect(panel(page).getByRole('article')).toHaveCount(2);
      expect(server.accepts).toHaveLength(1);

      await page.getByRole('button', { name: 'Cerrar propuestas' }).click();
      await expect(page.getByRole('button', { name: /^2 Lago di Misurina/ })).toBeVisible();
      await expect(panel(page)).toBeHidden();
    });
  }
});
