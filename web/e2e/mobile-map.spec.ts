import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';
import { neighbourZoom } from '../src/lib/camera';
import { cameraPadding, focusZoom } from '../src/lib/layout';

const stops = islandiaTripView.itinerary.chapters.flatMap((chapter) => chapter.stops);
const coords = stops.map((stop) => ({ coords: stop.coords as [number, number] }));

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('console', (message) => {
    // Lo que no se simula de la API (la sesión) falla en el proxy y no es del mapa.
    if (message.type() === 'error' && !message.location().url.includes('/api/v1/')) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/v1/public/trips/**', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/geometry') ? islandiaTripGeometry : islandiaTripView,
    }),
  );
});

test.afterEach(() => expect(errors).toEqual([]));

async function openStop(page: Page, index: number): Promise<void> {
  await page.goto(`/t/islandia-2026?stop=${stops[index]?.slug}`);
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
}

/** Web Mercator en fracciones del mundo, como la cámara. */
function mercator([lng, lat]: [number, number]): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

test('tocar cerca de una parada lleva a ella', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'La zona táctil es de móvil.');
  const current = 1;
  const target = 2;
  await openStop(page, current);

  const box = await page.locator('.maplibregl-canvas').boundingBox();
  if (box === null) throw new Error('No hay mapa.');
  const padding = cameraPadding(box, { isOverview: false, isPanelOpen: false });
  const zoom = neighbourZoom(coords, current, box, padding, focusZoom(box.width));
  const [fromX, fromY] = mercator(coords[current]!.coords);
  const [toX, toY] = mercator(coords[target]!.coords);
  const x = box.x + (padding.left + box.width - padding.right) / 2 + (toX - fromX) * 512 * 2 ** zoom;
  const y = box.y + (padding.top + box.height - padding.bottom) / 2 + (toY - fromY) * 512 * 2 ** zoom;

  // A 18 px del centro: fuera del círculo, dentro de los 44 px.
  await expect(async () => {
    await page.mouse.click(x, y + 18);
    await expect(page).toHaveURL(new RegExp(`stop=${stops[target]?.slug}$`), { timeout: 1_000 });
  }).toPass();
});

test('cruzar los 768 px cambia las capas sin recargar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'Parte del tamaño de móvil.');
  await openStop(page, 1);
  await page.evaluate(() => {
    document.body.dataset.sameDocument = 'si';
  });

  for (const viewport of [{ width: 900, height: 500 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(500);
  }
  await page.getByRole('button', { name: /^Cambiar a / }).click();
  await page.waitForLoadState('networkidle');

  await expect(page.locator('body')).toHaveAttribute('data-same-document', 'si');
  await expect(page).toHaveURL(new RegExp(`stop=${stops[1]?.slug}$`));
});

test('la tarjeta mide por la geometría los kilómetros que la API no da', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'Las tarjetas son de móvil.');
  await openStop(page, 1);

  await expect(page.getByText(/^[\d.,]+ km en coche$/).first()).toBeVisible();
});
