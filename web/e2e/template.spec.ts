import { test as base, expect } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/**
 * Una idea de viaje no lleva fecha de inicio ni fotos: el visor la cuenta en «Día N»
 * y no se rompe sin la primera foto que la portada y el panel dan por sentada.
 */
const template = structuredClone(islandiaTripView);
template.slug = 'dolomitas-5-dias';
template.title = 'Dolomitas en 5 días';
template.idea = true;
template.startDate = null;
for (const chapter of template.itinerary.chapters) {
  for (const stop of chapter.stops) stop.photos = [];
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

test('la idea de viaje se cuenta en «Día N» y se recorre sin fotos', async ({ page, isMobile }) => {
  test.skip(isMobile, 'El recorrido del visor se prueba en escritorio.');
  await page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) => route.fulfill({ json: template }));
  await page.route('**/api/v1/public/trips/dolomitas-5-dias/geometry', (route) =>
    route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' }),
  );
  await page.route('**/api/v1/auth/**', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"status":401}' }));

  await page.goto('/t/dolomitas-5-dias');
  await expect(page.getByRole('heading', { name: 'Dolomitas en 5 días' })).toBeVisible({ timeout: 30_000 });
  // Sin fecha de inicio no hay fechas reales en ninguna parte.
  await expect(page.getByText(/^Días 1–/).first()).toBeVisible();
  await expect(page.getByText(/\b(abr|may)\b/)).toHaveCount(0);

  await page.getByRole('button', { name: /Empezar el viaje/ }).click();
  await expect(page.getByText(/^Día 1$/).first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
});
