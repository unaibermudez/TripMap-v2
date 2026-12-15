import { test as base, expect, type Page } from '@playwright/test';

const ISLANDIA = {
  id: 'j1',
  slug: 'islandia-2026',
  title: 'Islandia 2026',
  description: 'La vuelta a la isla en once días.',
  startDate: '2026-04-29',
  days: 11,
  stops: 30,
  chapters: 6,
  trace: [[-21.9, 64.1], [-19.0, 63.4], [-15.2, 64.25], [-16.9, 65.7], [-18.1, 65.7], [-21.9, 64.1]],
};

const TEMPLATES = [
  { id: 't1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', description: null, startDate: null, days: 5, stops: 9, chapters: 3, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[12.09, 46.69], [12.3, 46.62], [11.67, 46.57], [11.35, 46.5]] },
  { id: 't2', slug: 'costa-vasca', title: 'Costa Vasca en 3 días', description: null, startDate: null, days: 3, stops: 9, chapters: 2, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[-3, 43.3], [-2.5, 43.4], [-1.9, 43.3]] },
];

async function mockCatalog(page: Page, catalog: unknown, status = 200): Promise<void> {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/public/catalog') {
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(catalog) });
    }
    if (path === '/api/v1/auth/providers') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google: false }) });
    // Sin sesión: el servidor responde 204 a un refresh sin cookie.
    if (path === '/api/v1/auth/refresh') return route.fulfill({ status: 401, contentType: 'application/problem+json', body: JSON.stringify({ status: 401, title: 'Unauthorized' }) });
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ status: 404, title: 'Not Found' }) });
  });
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

test.describe('la portada es el catálogo', () => {
  test('explica qué es TripMap y reúne viajes e itinerarios', async ({ page }) => {
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Viajes que se recorren, no que se hojean');
    await expect(page.getByRole('link', { name: 'Abrir Islandia 2026' })).toHaveAttribute('href', '/t/islandia-2026');

    const section = page.getByRole('region', { name: 'Viajes e itinerarios' });
    const hecho = section.getByRole('article').filter({ hasText: 'Islandia 2026' });
    await expect(hecho.getByText('Hecho', { exact: true })).toBeVisible();
    await expect(hecho.getByText('11 días')).toBeVisible();
    await expect(hecho.getByText('30 paradas')).toBeVisible();
    await expect(section.getByRole('link', { name: 'Dolomitas en 5 días' }).first()).toHaveAttribute('href', '/t/dolomitas-5-dias');
    await expect(section.getByText('Itinerario de 5 días')).toBeVisible();
    await expect(section.getByRole('link', { name: /Crea el tuyo/ })).toHaveAttribute('href', '/mis-viajes');
    // Ni la portada ni sus tarjetas desbordan en horizontal.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('sin viajes hechos sigue explicando TripMap y ofrece los itinerarios', async ({ page }) => {
    await mockCatalog(page, { journeys: [], templates: TEMPLATES });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Ver los itinerarios' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('article')).toHaveCount(TEMPLATES.length);
  });

  test('si el catálogo falla, la portada ofrece reintentar', async ({ page }) => {
    await mockCatalog(page, { status: 500, title: 'Internal Server Error' }, 500);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('No se ha podido cargar el catálogo.');
    await expect(page.getByRole('link', { name: 'Reintentar' })).toBeVisible();
  });

  test('una tarjeta lleva al visor del viaje', async ({ page }) => {
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');
    await page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('link', { name: 'Costa Vasca en 3 días' }).first().click();
    await expect(page).toHaveURL(/\/t\/costa-vasca$/);
  });
});
