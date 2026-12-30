import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';
import { neighbourZoom } from '../src/lib/camera';
import { cameraPadding, cardPhotoHeight, focusZoom } from '../src/lib/layout';
import { LAYER } from '../src/lib/mapLayers';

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

test('tocar o pulsar cerca de una parada lleva a ella', async ({ page, isMobile }) => {
  const current = 1;
  const target = 2;
  await openStop(page, current);

  const box = await page.locator('.maplibregl-canvas').boundingBox();
  if (box === null) throw new Error('No hay mapa.');
  const layout = { isOverview: false, isPanelOpen: false };
  // El zoom se calcula sin contar la tarjeta crecida; el centro, con ella.
  const zoom = neighbourZoom(coords, current, box, cameraPadding(box, layout), focusZoom(box.width));
  const viewportHeight = page.viewportSize()?.height ?? 0;
  const padding = cameraPadding(box, {
    ...layout,
    cardPhotoHeight: isMobile ? cardPhotoHeight(stops[current]?.photos[0], viewportHeight) : 0,
  });
  const [fromX, fromY] = mercator(coords[current]!.coords);
  const [toX, toY] = mercator(coords[target]!.coords);
  const x = box.x + (padding.left + box.width - padding.right) / 2 + (toX - fromX) * 512 * 2 ** zoom;
  const y = box.y + (padding.top + box.height - padding.bottom) / 2 + (toY - fromY) * 512 * 2 ** zoom;

  // A 18 px del centro: fuera del círculo, dentro de los 44 px.
  if (!isMobile) {
    await expect(async () => {
      await page.mouse.move(x, y + 17);
      await page.mouse.move(x, y + 18);
      await expect(page.getByRole('tooltip')).toContainText(stops[target]!.name, { timeout: 1_000 });
    }).toPass();
    await expect(page.locator('.maplibregl-canvas')).toHaveCSS('cursor', 'pointer');
  }
  await expect(async () => {
    await page.mouse.click(x, y + 18);
    await expect(page).toHaveURL(new RegExp(`stop=${stops[target]?.slug}$`), { timeout: 1_000 });
  }).toPass();
});

/** Espera a que estén puestas todas las capas del viaje, y solo esas. */
async function expectLayers(page: Page): Promise<void> {
  // El orden de apilado lo prueba Vitest: aquí solo cuáles hay.
  await expect
    .poll(
      async () => (await page.locator('[data-trip-layers]').getAttribute('data-trip-layers', { timeout: 1_000 }).catch(() => null))?.split(' ').sort(),
      { timeout: 30_000 },
    )
    .toEqual(Object.values(LAYER).sort());
}

test('cruzar los 768 px conserva las capas sin recargar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'Parte del tamaño de móvil.');
  const mobile = { width: 390, height: 844 };
  const desktop = { width: 1200, height: 800 };
  const toggleMobile = page.getByRole('button', { name: /^Cambiar a / });
  const basemap = (name: string) => page.getByRole('group', { name: 'Tipo de mapa' }).getByRole('button', { name });

  await openStop(page, 1);
  await page.evaluate(() => {
    document.body.dataset.sameDocument = 'si';
  });
  await expectLayers(page);

  // Cambio de mapa justo antes de cruzar: el style aún se está cargando.
  await toggleMobile.click();
  await page.setViewportSize(desktop);
  await expectLayers(page);

  await basemap('Satélite').click();
  await page.setViewportSize(mobile);
  await expectLayers(page);

  // Y justo después de cruzar.
  await page.setViewportSize(desktop);
  await basemap('Mapa').click();
  await expectLayers(page);

  await page.setViewportSize(mobile);
  await toggleMobile.click();
  await expectLayers(page);

  await expect(page.locator('body')).toHaveAttribute('data-same-document', 'si');
  await expect(page).toHaveURL(new RegExp(`stop=${stops[1]?.slug}$`));
});

test('la tarjeta mide por la geometría los kilómetros que la API no da', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'movil', 'Las tarjetas son de móvil.');
  await openStop(page, 1);

  await expect(page.getByText(/^[\d.,]+ km en coche$/).first()).toBeVisible();
});
