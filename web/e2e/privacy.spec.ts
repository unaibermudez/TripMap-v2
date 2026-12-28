import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    // Los enlaces legales de /registro van en el formulario, que solo sale con el registro abierto.
    if (path === '/auth/providers') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google: false, registration: true }) });
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/public/catalog') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [], templates: [] }) });
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ status: 404 }) });
  });
});

for (const from of ['/', '/registro']) {
  test(`se llega a la política de privacidad desde ${from}`, async ({ page }) => {
    await page.goto(from);
    await page.getByRole('link', { name: /pol[ií]tica de privacidad/i }).click();

    await expect(page).toHaveURL(/\/privacidad$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeVisible();
  });
}

for (const from of ['/', '/registro']) {
  test(`se llega a las condiciones de uso desde ${from}`, async ({ page }) => {
    await page.goto(from);
    await page.getByRole('link', { name: /condiciones de uso/i }).click();

    await expect(page).toHaveURL(/\/condiciones$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Condiciones de uso' })).toBeVisible();
  });
}

for (const [path, heading] of [['/privacidad', 'Tus derechos'], ['/condiciones', 'Qué no puedes subir']] as const) {
  test(`${path} se lee sin sesión y no desborda en un móvil estrecho`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(path);

    await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    expect(await page.evaluate(() => { const s = document.querySelector('main')!.parentElement!; return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(0);
  });
}
