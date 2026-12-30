import { test as base, expect, type Page, type Route } from '@playwright/test';

// Los círculos de las propuestas en el mapa del editor (10.3b). El mapa es un canvas: con una sola
// propuesta, el mapa se encuadra en ella y su círculo queda en el centro del canvas.

const STOP = {
  id: 's1', slug: 's1', name: 'Reikiavik', title: 'Reikiavik', country: 'IS', coords: [-21.94, 64.15], dayStart: 1, dayEnd: null,
  body: '', arrivalMode: null, arrivalVia: [], photos: [],
};
const ITINERARY = { chapters: [{ id: 'c1', title: 'Llegada', subtitle: null, color: '#c2410c', stops: [STOP] }] };
const TRIP = {
  id: 't1', slug: 'islandia', title: 'Islandia', description: null, idea: false, visibility: 'PRIVATE', startDate: null,
  featured: false, version: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', canEdit: true,
};
const LAT = 46.589;
const LNG = 12.255;
const PROPOSAL = {
  id: 'pa', position: 0, lat: LAT, lng: LNG, name: 'Lago di Misurina', country: 'IT', firstTakenAt: '2027-06-14T09:40:00',
  lastTakenAt: '2027-06-14T11:05:00', photoIds: ['a0000000-0000-4000-8000-000000000000'], status: 'PENDING',
};

interface Server {
  status: string;
  accepts: { id: string; body: Record<string, unknown> }[];
}

async function mockApi(page: Page): Promise<Server> {
  const server: Server = { status: 'PENDING', accepts: [] };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });
  const document: { chapters: { stops: object[] }[] } = structuredClone(ITINERARY);
  await page.route('**/media/**', (route) => route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACw=', 'base64') }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, TRIP, { ETag: '"1"' });
    if (path === '/trips/t1/geometry') return json(route, 200, { type: 'FeatureCollection', features: [] });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, document, { ETag: '"1"' });
    if (path === '/trips/t1/stop-proposals' && method === 'GET') {
      return json(route, 200, { id: 'b1', createdAt: '2027-06-20T10:00:00Z', status: 'READY', photosNoise: 0, photosWithoutGps: 0, proposals: [{ ...PROPOSAL, status: server.status }] });
    }
    const decision = /^\/trips\/t1\/stop-proposals\/(\w+)\/(accept|discard)$/.exec(path);
    if (decision?.[1] !== undefined && method === 'POST') {
      if (decision[2] === 'discard') {
        server.status = 'DISCARDED';
        return route.fulfill({ status: 204 });
      }
      server.accepts.push({ id: decision[1], body: request.postDataJSON() as Record<string, unknown> });
      server.status = 'ACCEPTED';
      document.chapters[0]?.stops.push({ ...STOP, id: 'nueva', name: 'Lago di Misurina', title: 'Lago di Misurina', coords: [LNG, LAT], arrivalMode: 'car' });
      return json(route, 200, { stopId: 'nueva', itinerary: document }, { ETag: '"2"' });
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

const card = (page: Page) => page.getByRole('article', { name: 'Lago di Misurina' });
const circles = (page: Page) => page.locator('[data-proposal-circles]');
const canvas = (page: Page) => page.locator('canvas.maplibregl-canvas').first();

async function openPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Más acciones', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Crear paradas desde fotos' }).click();
}

async function open(page: Page): Promise<void> {
  await page.goto('/mis-viajes/t1/editar');
  await openPanel(page);
  await expect(card(page)).toBeVisible();
}

/** El centro del canvas en coordenadas de página. */
async function center(page: Page): Promise<{ x: number; y: number }> {
  await canvas(page).scrollIntoViewIfNeeded();
  const box = await canvas(page).boundingBox();
  if (box === null) throw new Error('el canvas no tiene caja');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Clic en el círculo hasta que el mapa ha cargado y encuadrado: la tarjeta pasa a ser la actual. */
async function focusByClick(page: Page): Promise<void> {
  await expect(async () => {
    const { x, y } = await center(page);
    await page.mouse.click(x, y);
    await expect(card(page)).toHaveAttribute('aria-current', 'true', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

test.describe('propuestas en el mapa del editor', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1280) < 640, 'Arrastrar con el ratón se prueba en escritorio.');

  test('hay un círculo por propuesta pendiente mientras el panel está abierto', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '0');
    await openPanel(page);
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '1');
    await page.getByRole('button', { name: 'Cerrar propuestas' }).click();
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '0');
  });

  test('un clic en el círculo selecciona su tarjeta', async ({ page }) => {
    await mockApi(page);
    await open(page);
    await expect(card(page)).not.toHaveAttribute('aria-current', 'true');
    await focusByClick(page);
  });

  test('arrastrar el círculo mueve el punto y al aceptar se envía como corrección', async ({ page }) => {
    const server = await mockApi(page);
    await open(page);
    await focusByClick(page);
    const { x, y } = await center(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 5 });
    await page.mouse.move(x + 90, y + 45, { steps: 5 });
    await page.mouse.up();
    await expect(card(page)).toContainText('movido en el mapa');

    await page.getByRole('button', { name: 'Aceptar Lago di Misurina' }).click();
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '0');
    expect(server.accepts).toHaveLength(1);
    const body = server.accepts[0]?.body ?? {};
    // A la derecha y hacia abajo en pantalla: más longitud y menos latitud; si el mapa hubiera hecho pan, no habría cambio.
    expect(body.lng).toBeGreaterThan(LNG + 0.03);
    expect(body.lat).toBeLessThan(LAT - 0.01);
  });

  test('soltar el ratón fuera del canvas termina el arrastre en el último punto del mapa', async ({ page }) => {
    const server = await mockApi(page);
    await open(page);
    await focusByClick(page);
    const { x, y } = await center(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 5 });
    // Sale al panel y suelta allí.
    const aside = await page.getByRole('complementary', { name: 'Propuestas' }).boundingBox();
    if (aside === null) throw new Error('el panel no tiene caja');
    await page.mouse.move(aside.x + aside.width / 2, aside.y + 40, { steps: 5 });
    await page.mouse.up();
    // Al volver al mapa, el punto no debe seguir al cursor.
    await page.mouse.move(x - 100, y - 60, { steps: 8 });
    await page.mouse.move(x - 110, y - 70, { steps: 3 });

    await page.getByRole('button', { name: 'Aceptar Lago di Misurina' }).click();
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '0');
    const body = server.accepts[0]?.body ?? {};
    // Quedó a la derecha del centro (por donde salió); si siguiera al cursor, habría acabado a su izquierda.
    expect(body.lng).toBeGreaterThan(LNG + 0.01);
  });

  test('sin tocar el círculo no se envía corrección de coordenadas, y descartar lo quita', async ({ page }) => {
    const server = await mockApi(page);
    await open(page);
    await page.getByRole('button', { name: 'Descartar Lago di Misurina' }).click();
    await expect(circles(page)).toHaveAttribute('data-proposal-circles', '0');
    expect(server.accepts).toHaveLength(0);
  });
});
