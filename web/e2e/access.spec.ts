import { test, expect, type Page } from '@playwright/test';

/** Sesión anónima y Google configurado: lo justo para pintar las pantallas de acceso. */
async function mockAnonymous(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill(json({ google: true }));
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ status: 404, title: 'Not Found' }) });
  });
}

const SCREENS = [
  { name: 'entrar', url: '/login', heading: 'Entrar' },
  { name: 'crear cuenta', url: '/registro', heading: 'Crear cuenta' },
  { name: 'recuperar', url: '/recuperar-contrasena', heading: 'Recuperar la contraseña' },
  { name: 'restablecer', url: '/restablecer?token=abc', heading: 'Nueva contraseña' },
  { name: 'enlace caducado', url: '/restablecer', heading: 'Este enlace ya no vale' },
  { name: 'verificar', url: '/verificar-email', heading: 'Este enlace ya no vale' },
];

test.describe('escritorio', () => {
  test.skip(({ isMobile }) => isMobile, 'La disposición ancha se prueba en escritorio.');

  for (const screen of SCREENS) {
    test(`${screen.name}: columna de 400 px con el mapa a la izquierda`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await mockAnonymous(page);
      await page.goto(screen.url);

      const heading = page.getByRole('heading', { level: 1, name: screen.heading });
      await expect(heading).toBeVisible();
      const map = page.getByTestId('auth-map');
      await expect(map).toBeVisible();
      const mapBox = await map.boundingBox();
      const column = await heading.locator('xpath=..').boundingBox();
      expect(column!.width).toBe(400);
      expect(mapBox!.x + mapBox!.width).toBeLessThanOrEqual(column!.x);
      expect(mapBox!.height).toBeGreaterThan(600);
      // Es una imagen de fondo, no un mapa vivo: no hay lienzo de MapLibre.
      await expect(page.locator('canvas')).toHaveCount(0);
    });
  }

  test('con Google activo, el botón va antes del formulario y el único primario es Entrar', async ({ page }) => {
    await mockAnonymous(page);
    await page.goto('/login');

    const google = page.getByRole('link', { name: 'Continuar con Google' });
    await expect(google).toBeVisible();
    const submit = page.getByRole('button', { name: 'Entrar', exact: true });
    expect((await google.boundingBox())!.y).toBeLessThan((await submit.boundingBox())!.y);
    expect((await submit.boundingBox())!.height).toBe(48);
    expect((await page.getByLabel('Correo').boundingBox())!.height).toBe(44);
  });
});

for (const width of [360, 390]) {
  test.describe(`a ${width} px`, () => {
    for (const screen of SCREENS) {
      test(`${screen.name}: una columna, sin mapa y sin desbordar`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        const requested: string[] = [];
        page.on('request', (request) => requested.push(new URL(request.url()).pathname));
        await mockAnonymous(page);
        await page.goto(screen.url);

        await expect(page.getByRole('heading', { level: 1, name: screen.heading })).toBeVisible();
        await expect(page.getByTestId('auth-map')).toBeHidden();
        expect(await page.evaluate(() => { const s = document.querySelector('main')!.closest('.overflow-y-auto')!; return Math.max(s.scrollWidth - s.clientWidth, document.documentElement.scrollWidth - window.innerWidth); })).toBeLessThanOrEqual(0);
        expect(requested).not.toContain('/auth-mapa.jpg');
      });
    }
  });
}
