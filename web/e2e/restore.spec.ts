import { test as base, expect, type Page, type Route } from '@playwright/test';
import { afterAssistant, beforeAssistant, type TripSnapshot } from '../src/fixtures/backupApi';

interface Server {
  version: number;
  current: TripSnapshot;
  copy: TripSnapshot | null;
  /** Qué responde cada restauración, en orden; cuando se acaba, `ok`. */
  replies: ('ok' | 'conflict' | 'offline' | 'hold')[];
  omittedPhotos: number;
  /** Los `If-Match` de las restauraciones. */
  restores: (string | undefined)[];
  saveCalls: string[];
  /** Deja responder a las restauraciones retenidas. */
  release: () => void;
}

async function mockApi(page: Page, setup: Partial<Pick<Server, 'replies' | 'copy' | 'omittedPhotos'>> = {}): Promise<Server> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const server: Server = { version: 1, current: afterAssistant, copy: beforeAssistant, replies: [], omittedPhotos: 0, restores: [], saveCalls: [], release: () => release(), ...setup };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });
  const trip = () => ({
    id: 't1',
    slug: 'islandia-corta',
    title: server.current.title,
    description: null,
    idea: false,
    visibility: 'PRIVATE',
    startDate: null,
    featured: false,
    version: server.version,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    canEdit: true,
  });
  const etag = () => ({ ETag: `"${server.version}"` });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, trip(), etag());
    if (path === '/trips/t1/geometry') return json(route, 200, { type: 'FeatureCollection', features: [] });
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, { chapters: server.current.chapters }, etag());
    if (path === '/trips/t1/itinerary' && method === 'PUT') {
      server.saveCalls.push('PUT');
      server.version += 1;
      server.current = { ...server.current, chapters: (request.postDataJSON() as TripSnapshot).chapters };
      return json(route, 200, { chapters: server.current.chapters }, etag());
    }
    if (path === '/trips/t1/backup' && method === 'GET') return json(route, 200, { savedAt: server.copy === null ? null : '2026-12-29T18:05:00Z' });
    if (path === '/trips/t1/backup/restore') {
      const ifMatch = request.headers()['if-match'];
      server.restores.push(ifMatch);
      server.saveCalls.push('RESTORE');
      const reply = server.replies.shift() ?? 'ok';
      if (reply === 'offline') return route.abort('internetdisconnected');
      if (reply === 'hold') await held;
      if (reply === 'conflict' || ifMatch !== `"${server.version}"`) {
        server.version += 1;
        return json(route, 412, { status: 412, title: 'Precondition Failed' });
      }
      if (server.copy === null) return json(route, 404, { status: 404, type: 'urn:tripmap:problem:backup-not-found' });
      // Se intercambian: restaurar otra vez lo deshace. La versión puede subir en dos.
      [server.current, server.copy] = [server.copy, server.current];
      server.version += 2;
      return json(route, 200, { version: server.version, omittedPhotos: server.omittedPhotos });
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
        // Los fallos simulados de la API los registra el navegador como error: son esperados.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

const more = (page: Page) => page.getByRole('button', { name: 'Más acciones', exact: true });
const option = (page: Page) => page.getByRole('menuitem', { name: /^Restaurar la versión anterior/ });
const dialog = (page: Page) => page.getByRole('alertdialog', { name: '¿Volver a la versión anterior?' });
const tripTitle = (page: Page) => page.getByRole('textbox', { name: 'Título del viaje' });

async function open(page: Page): Promise<void> {
  await page.goto('/mis-viajes/t1/editar');
  await expect(tripTitle(page)).toBeVisible();
}

async function ask(page: Page): Promise<void> {
  await more(page).click();
  await option(page).click();
  await expect(dialog(page)).toBeVisible();
}

const restore = (page: Page) => dialog(page).getByRole('button', { name: 'Restaurar', exact: true }).click();

test('restaura la versión anterior y, restaurando otra vez, lo deshace', async ({ page }) => {
  const server = await mockApi(page);
  await open(page);
  await ask(page);
  await expect(dialog(page)).toContainText('29 de diciembre');
  await expect(dialog(page)).toContainText('también lo tuyo');
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();

  // Escape cierra sin restaurar y el foco vuelve al botón del menú.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(more(page)).toBeFocused();
  expect(server.restores).toHaveLength(0);

  await ask(page);
  await restore(page);
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByText('Versión restaurada.')).toBeAttached();
  await expect(tripTitle(page)).toHaveValue('Islandia corta');
  await expect(page.getByRole('button', { name: /Höfn/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Geysir/ })).toHaveCount(0);
  await expect(more(page)).toBeFocused();

  await ask(page);
  await restore(page);
  await expect(tripTitle(page)).toHaveValue('Islandia exprés');
  await expect(page.getByRole('button', { name: /Geysir/ })).toBeVisible();
  expect(server.restores).toEqual(['"1"', '"3"']);
  expect(server.saveCalls).toEqual(['RESTORE', 'RESTORE']);
});

test('dice cuántas fotos no se han recuperado', async ({ page }) => {
  await mockApi(page, { omittedPhotos: 2 });
  await open(page);
  await ask(page);
  await restore(page);
  const done = page.getByRole('alertdialog', { name: 'Versión restaurada' });
  await expect(done).toContainText('2 fotos ya no existen y no se han recuperado.');
  await done.getByRole('button', { name: 'Entendido' }).click();
  await expect(done).toBeHidden();
});

test('con cambios sin guardar, los guarda antes de restaurar', async ({ page }) => {
  const server = await mockApi(page);
  await open(page);
  await page.getByRole('button', { name: /Geysir/ }).click();
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('group', { name: /^Parada \d$/ }).getByLabel('Nombre que se ve').fill('El géiser');
  await ask(page);
  await restore(page);
  await expect(tripTitle(page)).toHaveValue('Islandia corta');
  expect(server.saveCalls).toEqual(['PUT', 'RESTORE']);
  expect(server.restores).toEqual(['"2"']);
});

test('ante un conflicto no restaura y pregunta como al guardar', async ({ page }) => {
  await mockApi(page, { replies: ['conflict'] });
  await open(page);
  await ask(page);
  await restore(page);
  const conflict = page.getByRole('alertdialog', { name: 'Alguien ha guardado otra versión' });
  await expect(conflict).toContainText('No se ha restaurado nada.');
  await conflict.getByRole('button', { name: 'Recargar la versión guardada' }).click();
  await expect(conflict).toBeHidden();
});

test('sin conexión no afirma nada, deja reintentar y manda una sola petición', async ({ page }) => {
  const server = await mockApi(page, { replies: ['offline', 'hold'] });
  await open(page);
  await ask(page);
  await restore(page);
  await expect(dialog(page).getByRole('alert')).toContainText('No sabemos si se ha restaurado');
  await dialog(page).getByRole('button', { name: 'Reintentar' }).dblclick();
  const busy = dialog(page).getByRole('button', { name: 'Restaurando…' });
  await expect(busy).toHaveAttribute('aria-disabled', 'true');
  await busy.click({ force: true });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  server.release();
  await expect(tripTitle(page)).toHaveValue('Islandia corta');
  expect(server.restores).toHaveLength(2);
});

test('mientras sube una foto no deja restaurar y dice por qué', async ({ page }) => {
  const server = await mockApi(page);
  // La subida no llega a responder: se queda en curso.
  await page.route('**/api/v1/trips/t1/photos**', () => {});
  await open(page);
  await page.getByRole('button', { name: /Geysir/ }).click();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'geiser.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('foto') });
  await expect(page.getByText('Subiendo…')).toBeVisible();
  await ask(page);
  await expect(dialog(page)).toContainText('Hay fotos subiéndose');
  const button = dialog(page).getByRole('button', { name: 'Restaurar', exact: true });
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await button.click({ force: true });
  expect(server.restores).toHaveLength(0);
});

test('sin copia, el menú no ofrece restaurar', async ({ page }) => {
  await mockApi(page, { copy: null });
  await open(page);
  await more(page).click();
  await expect(page.getByRole('menuitem', { name: /^Sugerir orden/ })).toBeVisible();
  await expect(option(page)).toHaveCount(0);
});

test('a 360 px, el menú y la confirmación caben', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockApi(page);
  await open(page);
  await more(page).click();
  const box = await option(page).boundingBox();
  expect(box !== null && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  await option(page).click();
  await expect(dialog(page)).toBeVisible();
  expect(await dialog(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
