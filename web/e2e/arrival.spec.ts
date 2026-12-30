import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';
import { cameraPadding, cardPhotoHeight } from '../src/lib/layout';

/** Islandia, con Kerið sin fotos. */
const trip = {
  ...islandiaTripView,
  itinerary: {
    chapters: islandiaTripView.itinerary.chapters.map((chapter) => ({
      ...chapter,
      stops: chapter.stops.map((stop) => (stop.slug === 'kerid' ? { ...stop, photos: [] } : stop)),
    })),
  },
};

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function open(page: Page, query: string): Promise<void> {
  await page.route('**/photos/**', (route) => route.fulfill({ body: PIXEL, contentType: 'image/png' }));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: trip });
    if (path === '/public/trips/islandia-2026/geometry') {
      return route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' });
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
  });
  await page.goto(`/t/islandia-2026${query}`);
  // La atribución llega con el style del mapa: el visor ya escucha el teclado.
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Abre con el reloj parado: la llegada solo avanza cuando el test lo dice. Se
 * avanza con `fastForward` y no con `runFor`, que pinta todos los fotogramas del
 * mapa y sin gráfica agota el plazo del test. `fastForward` no dispara los
 * temporizadores que nacen durante el salto: cada paso de la llegada lleva el suyo.
 */
async function openPaused(page: Page, query: string): Promise<void> {
  await page.clock.install();
  await open(page, query);
  await page.clock.pauseAt(Date.now() + 60_000);
}

const viewer = (page: Page) => page.locator('[data-viewer]');
const panel = (page: Page) => page.getByRole('complementary', { name: 'Detalle de la parada' });
const activeCard = (page: Page) => page.getByRole('navigation', { name: 'Paradas del viaje' }).locator('[aria-current="true"]');

/** Lo que se ve de la parada: la foto principal del panel o, en móvil, la de la tarjeta activa. */
const mainPhoto = (page: Page, isMobile: boolean) =>
  isMobile ? activeCard(page).locator('img') : panel(page).locator('[data-photo-box] img');

/** Ya puesta: en el panel, la foto a la vista; en móvil, la tarjeta crecida. */
async function expectThere(page: Page, isMobile: boolean): Promise<void> {
  await expect(viewer(page)).toHaveAttribute('data-arrival', 'there');
  if (isMobile) await expect(activeCard(page)).not.toHaveCSS('height', '136px');
  else await expect(panel(page).locator('[data-photo-box] > div').first()).toHaveCSS('opacity', '1');
}

async function expectTravelling(page: Page, isMobile: boolean): Promise<void> {
  await expect(viewer(page)).toHaveAttribute('data-arrival', 'travelling');
  if (isMobile) {
    await expect(activeCard(page)).toHaveCSS('height', '136px');
    await expect(activeCard(page).locator('img')).toHaveCount(0);
  } else {
    await expect(panel(page).locator('[data-photo-box] > div').first()).toHaveCSS('opacity', '0');
    // Las miniaturas que no se ven tampoco se pulsan ni se enfocan.
    await expect(panel(page).getByRole('button', { name: /^Ver foto \d+/ })).toHaveCount(0);
  }
}

test.describe('la llegada a una parada', () => {
  test('el mapa manda de camino, la foto al llegar, y una tecla salta la espera', async ({ page, isMobile }) => {
    await openPaused(page, '?stop=hveragerdi');
    await page.keyboard.press('ArrowLeft');
    await expectTravelling(page, isMobile);
    await page.clock.fastForward(1499);
    await expect(viewer(page)).toHaveAttribute('data-arrival', 'travelling');
    await page.clock.fastForward(1);
    await expect(viewer(page)).toHaveAttribute('data-arrival', 'arriving');
    await page.clock.fastForward(350);
    await expectThere(page, isMobile);

    await page.keyboard.press('ArrowRight');
    await expectTravelling(page, isMobile);
    await page.keyboard.press('Shift');
    await expectThere(page, isMobile);
  });

  test('un toque en la foto o en el mapa la deja terminada', async ({ page, isMobile }) => {
    await openPaused(page, '?stop=keflavik');
    await page.keyboard.press('ArrowRight');
    await expectTravelling(page, isMobile);
    if (isMobile) await page.mouse.click(30, 200);
    else await panel(page).getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click();
    await expect(viewer(page)).toHaveAttribute('data-arrival', 'there');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('avanzar deprisa tres paradas no espera ni mezcla fotos', async ({ page, isMobile }) => {
    await openPaused(page, '?stop=thingvellir');
    for (const slug of ['gullfoss', 'uthlid', 'seljalandsfoss']) {
      await page.keyboard.press('ArrowRight');
      await expect(page).toHaveURL(new RegExp(`stop=${slug}$`));
      await expectTravelling(page, isMobile);
      await page.clock.fastForward(300);
    }
    // Lo que le queda de vuelo a la última salida y, aparte, la entrada de la foto.
    await page.clock.fastForward(1200);
    await page.clock.fastForward(350);
    await expectThere(page, isMobile);
    await expect(mainPhoto(page, isMobile)).toHaveCount(1);
    await expect(mainPhoto(page, isMobile)).toHaveAttribute('src', /seljalandsfoss-1/);
  });

  test('con movimiento reducido la parada sale ya puesta', async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPaused(page, '?stop=thingvellir');
    await page.keyboard.press('ArrowRight');
    await expectThere(page, isMobile);
  });

  test('un enlace directo o una recarga abren la parada ya puesta', async ({ page, isMobile }) => {
    await openPaused(page, '?stop=thingvellir');
    await expectThere(page, isMobile);
    await page.reload();
    await expectThere(page, isMobile);
  });

  test('con la tarjeta crecida, el nombre de la parada queda sobre la atribución', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'La tarjeta solo crece en móvil.');
    // Apaisada y vertical. El nombre se pinta en el lienzo: su sitio sale de las cuentas de la cámara.
    for (const slug of ['jokulsarlon', 'seljalandsfoss']) {
      for (const height of [667, 740, 844]) {
        await page.setViewportSize({ width: 390, height });
        await open(page, `?stop=${slug}`);
        await expectThere(page, true);
        const photo = trip.itinerary.chapters.flatMap((chapter) => chapter.stops).find((stop) => stop.slug === slug)?.photos[0];
        const padding = cameraPadding(
          { width: 390, height },
          { isOverview: false, isPanelOpen: false, cardPhotoHeight: cardPhotoHeight(photo, height) },
        );
        const centre = (padding.top + height - padding.bottom) / 2;
        await expect(async () => {
          const attribution = await page.locator('.maplibregl-ctrl-bottom-left').boundingBox();
          expect(centre + 42).toBeLessThanOrEqual(attribution?.y ?? 0);
        }).toPass();
      }
    }
  });

  test('una parada sin fotos empieza por el nombre y su tarjeta no crece', async ({ page, isMobile }) => {
    await open(page, '?stop=kerid');
    await expect(viewer(page)).toHaveAttribute('data-arrival', 'there');
    if (isMobile) {
      await expect(activeCard(page)).toHaveCSS('height', '136px');
      await expect(activeCard(page).locator('img')).toHaveCount(0);
      return;
    }
    await expect(panel(page).locator('[data-photo-box]')).toHaveCount(0);
    // El nombre, justo bajo «← Paradas», sin hueco.
    const back = await panel(page).getByRole('button', { name: 'Paradas', exact: true }).boundingBox();
    const name = await panel(page).locator('#stop-panel-content p').first().boundingBox();
    expect((name?.y ?? 0) - ((back?.y ?? 0) + (back?.height ?? 0))).toBeLessThan(24);
  });
});
