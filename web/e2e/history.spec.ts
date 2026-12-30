import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** «Atrás» en el visor: cierra primero la foto y después la hoja, sin cambiar de parada. */
async function open(page: Page): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: islandiaTripView });
    if (path === '/public/trips/islandia-2026/geometry') return route.fulfill({ json: islandiaTripGeometry });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  // Se entra en la parada anterior y se avanza: hay una entrada a la que «atrás» no debe llegar antes de tiempo.
  await page.goto('/t/islandia-2026?stop=gullfoss');
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeAttached({ timeout: 30_000 });
  await page.keyboard.press('ArrowLeft');
  await atStop(page, 'thingvellir');
  // Ya en la parada: de camino, el toque en la foto solo termina la llegada.
  await expect(page.locator('[data-viewer]')).toHaveAttribute('data-arrival', 'there');
}

const atStop = (page: Page, id: string) => expect(page).toHaveURL(new RegExp(`\\?stop=${id}$`));
const layers = (page: Page) => page.evaluate(() => ((window.history.state as { layers?: string[] } | null)?.layers ?? []).join());
const sheet = (page: Page) => page.getByRole('complementary', { name: 'Detalle de la parada' });
const gallery = (page: Page) => page.getByRole('dialog');
const openSheet = (page: Page) => page.getByRole('button', { name: /^Abrir el relato de / }).click();
const openGallery = (page: Page) => page.getByRole('button', { name: 'Ver las fotos a pantalla completa' }).click();
const closeGallery = (page: Page) => gallery(page).getByRole('button', { name: /^(Volver al mapa|Cerrar las fotos)$/ }).click();
const closeSheet = (page: Page) => page.getByRole('button', { name: 'Cerrar el relato' }).click();

test.describe('atrás en móvil', () => {
  test.skip(({ isMobile }) => !isMobile, 'La hoja es del móvil.');

  test('cierra la foto, después la hoja y solo entonces cambia de parada', async ({ page }) => {
    await open(page);
    await openSheet(page);
    await openGallery(page);
    expect(await layers(page)).toBe('sheet,gallery');

    await page.goBack();
    await expect(gallery(page)).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await atStop(page, 'thingvellir');

    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await atStop(page, 'thingvellir');

    await page.goBack();
    await atStop(page, 'gullfoss');
  });

  test('volver a la portada desde la hoja deja atrás la última parada vista, no la de cuando se abrió', async ({ page }) => {
    await open(page);
    await openSheet(page);
    const back = sheet(page).getByRole('button', { name: 'Volver a la portada' });
    while (!(await back.isVisible())) await sheet(page).getByRole('button', { name: /^Anterior: / }).click();
    await atStop(page, 'keflavik');
    await back.click();
    await expect(page).toHaveURL(/islandia-2026$/);

    await page.goBack();
    await atStop(page, 'keflavik');
    await expect(sheet(page)).toHaveCount(0);
    await page.goBack();
    await atStop(page, 'gullfoss');
  });

  test('volver a la portada tras deshacer camino con la hoja abierta no deja dos entradas iguales', async ({ page }) => {
    await open(page);
    await page.goto('/t/islandia-2026?stop=keflavik');
    await expect(page.getByRole('button', { name: /^Abrir el relato de / })).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('ArrowRight');
    await openSheet(page);
    await page.keyboard.press('ArrowLeft');
    await atStop(page, 'keflavik');
    const before = await page.evaluate(() => window.history.length);
    await sheet(page).getByRole('button', { name: 'Volver a la portada' }).click();
    await expect(page).toHaveURL(/islandia-2026$/);
    expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(before);

    await page.goBack();
    await atStop(page, 'keflavik');
    // Antes de la recarga del visor: la misma parada no se repite.
    await page.goBack();
    await atStop(page, 'thingvellir');
  });

  test('cerrar con la X, con Esc o arrastrando no deja entradas huérfanas', async ({ page }) => {
    await open(page);
    await openSheet(page);
    for (const close of [() => closeGallery(page), () => page.keyboard.press('Escape')]) {
      await openGallery(page);
      await close();
      await expect(gallery(page)).toHaveCount(0);
      await expect.poll(() => layers(page)).toBe('sheet');
    }
    await closeSheet(page);
    await expect.poll(() => layers(page)).toBe('');

    await openSheet(page);
    const box = await sheet(page).boundingBox();
    if (box === null) throw new Error('sin hoja');
    await page.mouse.move(box.x + box.width / 2, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height, { steps: 5 });
    await page.mouse.up();
    await expect(sheet(page)).toHaveCount(0);
    await expect.poll(() => layers(page)).toBe('');

    await atStop(page, 'thingvellir');
    await page.goBack();
    await atStop(page, 'gullfoss');
  });

  test('el cierre del diálogo que hace Android por su cuenta solo cierra la foto', async ({ page }) => {
    await open(page);
    await openSheet(page);
    await openGallery(page);

    // Lo que hace el gesto de atrás con CloseWatcher: pide cerrar el `<dialog>` sin tocar el historial.
    await gallery(page).evaluate((dialog) => (dialog as HTMLDialogElement).requestClose());

    await expect(gallery(page)).toHaveCount(0);
    await expect.poll(() => layers(page)).toBe('sheet');
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await atStop(page, 'thingvellir');
  });

  test('cambiar de parada con la hoja abierta sustituye la entrada', async ({ page }) => {
    await open(page);
    await openSheet(page);
    const length = await page.evaluate(() => window.history.length);

    await sheet(page).getByRole('button', { name: /Siguiente/ }).click();
    await atStop(page, 'gullfoss');
    await sheet(page).getByRole('button', { name: /Siguiente/ }).click();
    await atStop(page, 'uthlid');
    expect(await page.evaluate(() => window.history.length)).toBe(length);

    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await atStop(page, 'uthlid');
  });

  test('«adelante» vuelve a abrir, y recargar con la foto abierta no deja un «atrás» sin efecto', async ({ page }) => {
    await open(page);
    await openSheet(page);
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await page.goForward();
    await expect(sheet(page)).toBeVisible();

    await openGallery(page);
    await page.reload();
    // Las entradas se deshacen al montar el visor: primero, que haya montado.
    await expect(page.getByRole('button', { name: /^Abrir el relato de / })).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => layers(page)).toBe('');
    await expect(gallery(page)).toHaveCount(0);
    await atStop(page, 'thingvellir');
    await page.goBack();
    await atStop(page, 'gullfoss');
  });
});

test.describe('atrás en escritorio', () => {
  test.skip(({ isMobile }) => isMobile === true, 'En móvil está arriba.');

  test('cierra la galería sin cambiar de parada, y cerrarla desde la pantalla no deja entradas', async ({ page }) => {
    await open(page);
    await openGallery(page);
    await page.goBack();
    await expect(gallery(page)).toHaveCount(0);
    await atStop(page, 'thingvellir');

    for (const close of [() => closeGallery(page), () => page.keyboard.press('Escape')]) {
      await openGallery(page);
      await close();
      await expect(gallery(page)).toHaveCount(0);
      await expect.poll(() => layers(page)).toBe('');
    }
    await page.goBack();
    await atStop(page, 'gullfoss');
  });
});
