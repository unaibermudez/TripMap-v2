import { test as base, expect } from '@playwright/test';

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // Los 404 y 500 simulados los registra el navegador como error: son esperados.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/auth/**', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"status":401}' }));
});

test.describe('estados con cabecera', () => {
  test('una ruta que no existe es un 404 con cabecera y salida a la portada', async ({ page }) => {
    await page.goto('/esta-ruta-no-existe');
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeVisible();
    await page.getByRole('link', { name: 'Volver a la portada' }).click();
    await expect(page).toHaveURL('/');
  });

  test('un fallo al cargar ofrece «Reintentar», que vuelve a pedir la página', async ({ page }) => {
    let failing = true;
    await page.route('**/api/v1/public/shared/**', (route) => {
      // Primero falla; después el enlace ya no existe: prueba que «Reintentar» vuelve a pedir la página.
      const status = failing ? 500 : 404;
      return route.fulfill({ status, contentType: 'application/problem+json', body: `{"status":${status}}` });
    });
    await page.goto('/s/token-de-prueba');
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No se ha podido cargar el viaje' })).toBeVisible();
    failing = false;
    // «Reintentar» recarga la página: se espera a que vuelva a pedirla antes de mirar el resultado.
    const retried = page.waitForResponse('**/api/v1/public/shared/**');
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await retried;
    await expect(page.getByRole('heading', { name: 'Enlace no válido' })).toBeVisible({ timeout: 15_000 });
  });
});
