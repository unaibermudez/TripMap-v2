import { test as base, expect, type Page, type Route } from '@playwright/test';

const PHOTO_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
// Un PNG de 1×1: lo que el servidor de las fotos devolvería.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

interface Server {
  uploads: number;
  puts: { photos: { src: string; caption: string | null }[] }[];
}

const trip = {
  id: 't1', slug: 'islandia-corta', title: 'Islandia corta', description: null, idea: false, visibility: 'PRIVATE', startDate: null,
  featured: false, version: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', canEdit: true,
};

const itinerary = {
  chapters: [
    {
      id: 'c1', title: 'Llegada', subtitle: null, color: '#c2410c',
      stops: [{ id: 's1', slug: 'reikiavik', name: 'Reikiavik', title: 'Reikiavik', country: 'IS', coords: [-21.94, 64.15], dayStart: 1, dayEnd: null, body: '', arrivalMode: null, arrivalVia: [], photos: [] }],
    },
  ],
};

async function mockApi(page: Page): Promise<Server> {
  const server: Server = { uploads: 0, puts: [] };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });

  await page.route('**/media/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, trip, { ETag: '"1"' });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, itinerary, { ETag: '"1"' });
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      const body = request.postDataJSON() as { chapters: { stops: { photos: { src: string; caption: string | null }[] }[] }[] };
      server.puts.push({ photos: body.chapters[0]?.stops[0]?.photos ?? [] });
      return json(route, 200, body, { ETag: '"2"' });
    }
    if (path === '/trips/t1/photos' && method === 'POST') {
      server.uploads += 1;
      return json(route, 201, { id: PHOTO_ID, src: `/media/${PHOTO_ID}/large`, width: 1, height: 1 });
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

test.describe('fotos de una parada en el editor', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo del editor se prueba en escritorio.');

  test('se sube una foto, se le pone pie y se guarda con el itinerario', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^1 Reikiavik/ }).click();
    const group = page.getByRole('group', { name: /^Parada \d+$/ });

    await group.getByLabel('Añadir una foto').setInputFiles({ name: 'costa.png', mimeType: 'image/png', buffer: PNG });
    await expect(group.getByLabel('Pie de la foto 1')).toBeVisible();
    expect(server.uploads).toBe(1);
    // Se enseña la miniatura de la foto subida, no la grande.
    await expect(group.locator(`img[src="/media/${PHOTO_ID}/thumb"]`)).toBeVisible();

    await group.getByLabel('Pie de la foto 1').fill('La costa');
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Guardado$/ })).toBeVisible();
    expect(server.puts).toEqual([{ photos: [expect.objectContaining({ src: `/media/${PHOTO_ID}/large`, caption: 'La costa' })] }]);
  });

  test('un fichero que no es JPEG ni PNG no se sube y se dice por qué', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^1 Reikiavik/ }).click();
    const group = page.getByRole('group', { name: /^Parada \d+$/ });

    await group.getByLabel('Añadir una foto').setInputFiles({ name: 'iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('x') });

    await expect(group.getByRole('alert')).toContainText('«iphone.heic» no es JPEG ni PNG.');
    expect(server.uploads).toBe(0);
  });

  test('se quita una foto del borrador', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^1 Reikiavik/ }).click();
    const group = page.getByRole('group', { name: /^Parada \d+$/ });
    await group.getByLabel('Añadir una foto').setInputFiles({ name: 'costa.png', mimeType: 'image/png', buffer: PNG });
    await expect(group.getByLabel('Pie de la foto 1')).toBeVisible();

    await group.getByRole('button', { name: 'Quitar la foto 1' }).click();

    await expect(group.getByLabel('Pie de la foto 1')).toHaveCount(0);
    await expect(group.getByText('Añadir una foto')).toBeVisible();
  });
});
