import { expect, test } from '@playwright/test';

/** «Mis viajes» en móvil: «Editar» y «Ver» van en el menú y el título tiene sitio. */
test('a 360 px el título del viaje tiene sitio y no salen «Editar» ni «Ver» en la fila', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const items = [
    { id: '1', kind: 'JOURNEY', slug: 'islandia', startDate: null, stopCount: 3, title: 'Islandia en furgoneta', updatedAt: '2026-05-01T10:00:00Z', version: 1, visibility: 'PRIVATE' },
  ];
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill({ json: { google: false } });
    if (path === '/auth/refresh') return route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } });
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/trips') return route.fulfill({ json: { items, page: 0, size: 100, totalItems: 1 } });
    if (path === '/public/catalog') return route.fulfill({ json: { journeys: [], templates: [] } });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  await page.goto('/mis-viajes');
  const row = page.getByRole('listitem').filter({ hasText: 'Islandia en furgoneta' });
  const title = row.getByRole('heading', { level: 2 });
  await expect(title).toBeVisible();

  expect((await title.boundingBox())?.width).toBeGreaterThan(150);
  await expect(row.getByRole('link', { name: 'Editar Islandia en furgoneta' })).toBeHidden();
  await expect(row.getByRole('link', { name: 'Ver Islandia en furgoneta' })).toBeHidden();
});
