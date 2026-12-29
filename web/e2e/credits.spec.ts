import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/public/trips') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], page: 0, size: 100, totalItems: 0 }) });
    if (path === '/public/catalog') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [], templates: [] }) });
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ status: 404 }) });
  });
});

test('se llega a los créditos desde el pie de la portada, con enlaces al original y a la licencia', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Créditos de las fotos' }).click();

  await expect(page).toHaveURL(/\/creditos$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Créditos de las fotos' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(11);
  await expect(page.locator('main a[href^="https://commons.wikimedia.org/wiki/File:"]').first()).toBeVisible();
  await expect(page.locator('main a[href^="https://creativecommons.org/licenses/"]').first()).toBeVisible();
});

test('se leen sin sesión y no desbordan en un móvil estrecho', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/creditos');

  await expect(page.getByRole('heading', { level: 2, name: 'Dolomitas en 5 días' })).toBeVisible();
  expect(await page.evaluate(() => { const s = document.querySelector('main')!.parentElement!; return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(0);
});
