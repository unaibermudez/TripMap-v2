import { test as base, expect, type Page, type Route } from '@playwright/test';

/** Un viaje mínimo: dos capítulos, uno de una sola parada, y ninguna foto. */
const ITINERARY = {
  chapters: [
    {
      id: 'c1',
      title: 'Llegada',
      subtitle: null,
      color: '#c2410c',
      stops: [
        { id: 's1', slug: 'reikiavik', name: 'Reikiavik', title: 'Reikiavik', country: 'IS', coords: [-21.94, 64.15], dayStart: 1, dayEnd: null, body: '', arrivalMode: null, arrivalVia: [], photos: [] },
      ],
    },
    {
      id: 'c2',
      title: 'Sur',
      subtitle: null,
      color: '#0f766e',
      stops: [
        { id: 's2', slug: 'vik', name: 'Vík', title: 'Vík', country: 'IS', coords: [-19.0, 63.42], dayStart: 2, dayEnd: null, body: 'Playa negra.', arrivalMode: 'car', arrivalVia: [], photos: [] },
        { id: 's3', slug: 'hofn', name: 'Höfn', title: 'Höfn', country: 'IS', coords: [-15.2, 64.25], dayStart: 3, dayEnd: null, body: '', arrivalMode: 'car', arrivalVia: [], photos: [] },
      ],
    },
  ],
};

const TRIP = {
  id: 't1',
  slug: 'islandia-corta',
  title: 'Islandia corta',
  description: null,
  kind: 'JOURNEY',
  visibility: 'PRIVATE',
  startDate: null,
  featured: false,
  version: 1,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  canEdit: true,
};

type PutReply = 'ok' | 'conflict' | 'invalid';

interface Server {
  version: number;
  puts: { ifMatch: string | undefined; body: { chapters: { stops: { name: string }[] }[] } }[];
  /** Qué responde cada PUT, en orden; cuando se acaba, `ok`. */
  replies: PutReply[];
  logouts: number;
}

async function mockApi(page: Page, replies: PutReply[] = [], canEdit = true): Promise<Server> {
  const server: Server = { version: 1, puts: [], replies, logouts: 0 };
  let document = structuredClone(ITINERARY);
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/auth/logout') {
      server.logouts += 1;
      return route.fulfill({ status: 204 });
    }
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, { ...TRIP, canEdit, version: server.version }, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/geometry') {
      const feature = (stopId: string, extra: object) => ({
        type: 'Feature',
        properties: { stopId, source: 'OSRM', ...extra },
        geometry: { type: 'LineString', coordinates: [[-19, 63.4], [-15.2, 64.25]] },
      });
      return json(route, 200, { type: 'FeatureCollection', features: [feature('s2', { distanceM: 132000, durationS: 6600 }), feature('s3', {})] });
    }
    if (path === '/trips/t1/suggested-order') {
      return json(route, 200, {
        chapters: [{ chapterId: 'c1', stopIds: ['s1'] }, { chapterId: 'c2', stopIds: ['s3', 's2'] }],
        currentDistanceM: 500000,
        suggestedDistanceM: 416000,
      });
    }
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, document, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      const body = request.postDataJSON() as typeof ITINERARY;
      server.puts.push({ ifMatch: request.headers()['if-match'], body });
      const reply = server.replies.shift() ?? 'ok';
      if (reply === 'conflict') {
        // Otra pestaña ha guardado entretanto.
        server.version += 1;
        return json(route, 412, { status: 412, title: 'Precondition Failed' });
      }
      if (reply === 'invalid') {
        return json(route, 422, {
          status: 422,
          title: 'Itinerario no válido',
          detail: 'El itinerario no cumple las reglas del servidor.',
          errors: [{ pointer: '/chapters/1/stops/1/name', code: 'reserved', message: 'Ese nombre no se admite.' }],
        });
      }
      server.version += 1;
      document = body;
      return json(route, 200, document, { ETag: `"${server.version}"` });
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
        // Los 4xx simulados de la API los registra el navegador como error: son esperados.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

async function renameStop(page: Page, from: string, to: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(from) }).click();
  await page.getByRole('group', { name: /^Parada \d$/ }).getByLabel('Nombre').fill(to);
}

test.describe('guardar el itinerario', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo del editor se prueba en escritorio.');

  test('guarda con If-Match y pasa por «Cambios sin guardar», «Guardando…» y «Guardado»', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const save = page.getByRole('button', { name: 'Guardar', exact: true });
    await expect(save).toBeDisabled();

    await renameStop(page, 'Höfn', 'Hofn');
    await expect(page.getByRole('status').filter({ hasText: 'Cambios sin guardar' })).toBeVisible();
    await save.click();
    await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
    await expect(save).toBeDisabled();
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0]?.ifMatch).toBe('"1"');
    expect(server.puts[0]?.body.chapters[1]?.stops[1]?.name).toBe('Hofn');
  });

  test('un 412 ofrece sobrescribir con mis cambios', async ({ page }) => {
    const server = await mockApi(page, ['conflict']);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Höfn', 'Hofn');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Alguien ha guardado otra versión' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Sobrescribir con mis cambios' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
    expect(server.puts.map((put) => put.ifMatch)).toEqual(['"1"', '"2"']);
    expect(server.puts[1]?.body.chapters[1]?.stops[1]?.name).toBe('Hofn');
  });

  test('el diálogo de conflicto es obligatorio: Escape, aunque se pulse dos veces, no lo cierra', async ({ page }) => {
    await mockApi(page, ['conflict']);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Höfn', 'Hofn');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Alguien ha guardado otra versión' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Recargar la versión guardada' })).toBeVisible();
  });

  test('un 412 permite recargar la versión guardada y descartar lo mío', async ({ page }) => {
    await mockApi(page, ['conflict']);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Höfn', 'Hofn');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('button', { name: 'Recargar la versión guardada' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Höfn/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toBeDisabled();
  });

  test('un 422 pinta el error en su campo y abre la parada', async ({ page }) => {
    await mockApi(page, ['invalid']);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Vík', 'Vik');
    await page.getByRole('button', { name: /Vik/ }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByLabel('Nombre')).toHaveAccessibleDescription('Ese nombre no se admite.');
    await expect(page.getByLabel('Nombre')).toHaveValue('Höfn');
    await page.getByRole('button', { name: '1 error' }).click();
    await expect(page.getByLabel('Nombre')).toBeFocused();
  });

  test('con errores del cliente no envía y el resumen lleva a la parada', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Vík', '');
    await page.getByRole('button', { name: 'Parada sin nombre' }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await page.getByRole('button', { name: '1 error' }).click();
    await expect(page.getByLabel('Nombre')).toBeFocused();
    expect(server.puts).toHaveLength(0);
  });

  test('salir con cambios sin guardar pide confirmación', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Höfn', 'Hofn');
    await page.getByRole('link', { name: 'Ver en el visor' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Tienes cambios sin guardar' });
    await dialog.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(page).toHaveURL(/\/editar$/);
    await page.getByRole('link', { name: 'Ver en el visor' }).click();
    await dialog.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(page).toHaveURL(/\/mis-viajes\/t1\/ver$/);
  });

  test('«Salir» con cambios sin guardar no cierra la sesión hasta confirmar', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await renameStop(page, 'Höfn', 'Hofn');
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Salir', exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Tienes cambios sin guardar' });
    await dialog.getByRole('button', { name: 'Seguir editando' }).click();
    await expect(page).toHaveURL(/\/editar$/);
    expect(server.logouts).toBe(0);

    await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Salir', exact: true }).click();
    await dialog.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
    await expect(page).toHaveURL('/');
    expect(server.logouts).toBe(1);
  });
});

test.describe('distancias y orden sugerido', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo del editor se prueba en escritorio.');

  test('la parada abierta enseña su tramo por carretera si lo hay', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /Vík/ }).click();
    await expect(page.getByText('132 km · 1 h 50 min por carretera')).toBeVisible();
    await page.getByRole('button', { name: /Höfn/ }).click();
    await expect(page.getByText('por carretera')).toHaveCount(0);
  });

  test('«Sugerir orden» ahorra, se aplica al borrador con los días en su sitio y se guarda', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: 'Sugerir orden' }).click();
    await expect(page.getByText('Ahorras 84 km en línea recta')).toBeVisible();
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Cambios sin guardar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sugerir orden' })).toBeDisabled();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
    const stops = server.puts[0]?.body.chapters[1]?.stops as { name: string; dayStart: number }[] | undefined;
    expect(stops?.map((stop) => [stop.name, stop.dayStart])).toEqual([['Höfn', 2], ['Vík', 3]]);
  });

  test('una sugerencia no reaparece tras editar y guardar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: 'Sugerir orden' }).click();
    await expect(page.getByRole('button', { name: 'Aplicar' })).toBeVisible();
    await renameStop(page, 'Höfn', 'Hofn');
    await expect(page.getByRole('button', { name: 'Aplicar' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aplicar' })).toHaveCount(0);
    await expect(page.getByText('Ahorras')).toHaveCount(0);
  });
});

test('un viaje público ajeno se lee pero el editor dice «Sin permiso»', async ({ page }) => {
  await mockApi(page, [], false);
  await page.goto('/mis-viajes/t1/editar');
  await expect(page.getByRole('heading', { name: 'Sin permiso' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toHaveCount(0);
});

test('el dueño ve en el visor un viaje privado sin fotos y con un capítulo de una parada', async ({ page }) => {
  await mockApi(page);
  await page.goto('/mis-viajes/t1/ver');
  await expect(page.getByRole('heading', { name: 'Islandia corta', level: 1 })).toBeVisible();
  // Desde la portada, → empieza el viaje y otra vez pasa a la segunda parada.
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\?stop=reikiavik$/);
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/mis-viajes/t1/editar');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\?stop=vik$/);
});

test.describe('la cabecera del editor', () => {
  test('una sola cabecera lleva la ruta, el estado y Ver, Compartir y Guardar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'En móvil se prueba a 360 px, más abajo.');
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const header = page.getByRole('banner');
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(header.getByRole('navigation', { name: 'Ruta' }).getByRole('link', { name: 'Mis viajes' })).toHaveAttribute('href', '/mis-viajes');
    await expect(header.getByRole('heading', { level: 1, name: 'Islandia corta' })).toBeVisible();
    await expect(header.getByRole('navigation', { name: 'Principal' })).toHaveCount(0);
    await expect(header.getByRole('link', { name: 'Nuevo viaje' })).toHaveCount(0);
    await expect(header.getByRole('link', { name: 'Ver en el visor' })).toBeVisible();
    await expect(header.getByRole('button', { name: /^Compartir/ })).toBeVisible();
    // Guardar es el único primario y espera a que haya cambios.
    await expect(header.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await renameStop(page, 'Höfn', 'Hofn');
    await expect(header.getByRole('status')).toHaveText('Cambios sin guardar');
    await expect(header.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  test('a 360 px cabe sin desbordar y conserva Ver, Compartir, Guardar y el estado', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const header = page.getByRole('banner');
    await expect(header.getByRole('button', { name: 'Guardar' })).toBeVisible();
    await expect(header.getByRole('link', { name: 'Ver en el visor' })).toBeVisible();
    await expect(header.getByRole('button', { name: /^Compartir/ })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Cuenta' })).toBeVisible();
    await expect.poll(async () => (await header.boundingBox())?.height).toBe(56);
    const overflow = await page.evaluate(() => {
      const el = document.querySelector('header');
      return { page: document.documentElement.scrollWidth - window.innerWidth, header: (el?.scrollWidth ?? 0) - (el?.clientWidth ?? 0) };
    });
    expect(overflow).toEqual({ page: 0, header: 0 });
  });
});
