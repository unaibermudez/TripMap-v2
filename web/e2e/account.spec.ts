import { test as base, expect, type Page, type Route } from '@playwright/test';

interface Server {
  deletions: { email: string; password: string | null }[];
}

async function mockApi(page: Page, options: { deleteStatus?: number } = {}): Promise<Server> {
  const server: Server = { deletions: [] };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body) });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me' && method === 'GET') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/me/export') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ account: { email: 'ana@example.com' }, trips: [] }) });
    }
    if (path === '/me' && method === 'DELETE') {
      server.deletions.push(request.postDataJSON() as { email: string; password: string | null });
      if ((options.deleteStatus ?? 204) === 204) return route.fulfill({ status: 204 });
      return json(route, 403, { status: 403, title: 'Forbidden', detail: 'La contraseña no es correcta.' });
    }
    if (path === '/public/trips') return json(route, 200, { items: [], page: 0, size: 100, totalItems: 0 });
    if (path === '/public/catalog') return json(route, 200, { journeys: [], templates: [] });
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

test.describe('mi cuenta', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo se prueba en escritorio.');

  test('descarga los datos como fichero JSON', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mi-cuenta');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar', exact: true }).click()]);

    expect(download.suggestedFilename()).toBe('tripmap-mis-datos.json');
  });

  test('el botón de borrar espera a que se escriba el email', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mi-cuenta');
    const button = page.getByRole('button', { name: 'Borrar la cuenta para siempre' });
    await expect(button).toBeDisabled();

    await page.getByLabel(/Escribe tu correo/).fill('otra@example.com');
    await expect(button).toBeDisabled();
    await page.getByLabel(/Escribe tu correo/).fill('Ana@Example.com');
    await expect(button).toBeEnabled();
  });

  test('borra la cuenta y vuelve a la portada sin sesión', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mi-cuenta');
    await page.getByLabel(/Escribe tu correo/).fill('ana@example.com');
    await page.getByLabel(/^Contraseña/).fill('una-contraseña-larga-1');

    await page.getByRole('button', { name: 'Borrar la cuenta para siempre' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
    expect(server.deletions).toEqual([{ email: 'ana@example.com', password: 'una-contraseña-larga-1' }]);
  });

  test('si la contraseña no vale, lo dice y la cuenta sigue', async ({ page }) => {
    await mockApi(page, { deleteStatus: 403 });
    await page.goto('/mi-cuenta');
    await page.getByLabel(/Escribe tu correo/).fill('ana@example.com');
    await page.getByLabel(/^Contraseña/).fill('mal');

    await page.getByRole('button', { name: 'Borrar la cuenta para siempre' }).click();

    await expect(page.getByRole('alert')).toContainText('La contraseña no es correcta.');
    await expect(page).toHaveURL(/mi-cuenta/);
  });
});

test('«Datos de la cuenta» muestra el email y si está verificado', async ({ page }) => {
  await mockApi(page);
  await page.goto('/mi-cuenta');

  const details = page.getByRole('region', { name: 'Datos de la cuenta' });
  await expect(details).toContainText('ana@example.com');
  await expect(details).toContainText('Verificado');
});

for (const width of [360, 390]) {
  test(`a ${width} px la cuenta no desborda`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(page);
    await page.goto('/mi-cuenta');
    await expect(page.getByRole('heading', { name: 'Borrar mi cuenta' })).toBeVisible();

    const overflow = await page.evaluate(() => {
      const s = document.querySelector('main')!.closest('.overflow-y-auto')!;
      return Math.max(s.scrollWidth - s.clientWidth, document.documentElement.scrollWidth - window.innerWidth);
    });
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
