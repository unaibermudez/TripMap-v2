import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** Islandia con un día por parada: treinta chips, que no caben. */
const thirtyDays = (() => {
  let day = 0;
  const chapters = islandiaTripView.itinerary.chapters.map((chapter) => ({
    ...chapter,
    stops: chapter.stops.map((stop) => {
      day += 1;
      return { ...stop, dayStart: day, dayEnd: day };
    }),
  }));
  return { ...islandiaTripView, itinerary: { chapters } };
})();

async function mockApi(page: Page, { signedIn = false, trip = islandiaTripView } = {}): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/auth/refresh') {
      return signedIn ? route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } }) : route.fulfill({ status: 204 });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: trip });
    if (path === '/public/trips/islandia-2026/geometry') {
      return route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' });
    }
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
  });
}

async function open(page: Page, query = '?stop=thingvellir'): Promise<void> {
  await page.goto(`/t/islandia-2026${query}`);
  // El panel se pinta antes de que el visor escuche el teclado: la atribución llega con el style del
  // mapa, ya con todo montado. Sin esperarla, la primera tecla se puede perder.
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({ timeout: 30_000 });
}

const panelOf = (page: Page) => page.getByRole('complementary', { name: 'Detalle de la parada' });
const daysOf = (page: Page) => page.getByRole('navigation', { name: 'Días del viaje' });
const searchOf = (page: Page) => page.getByRole('searchbox', { name: 'Buscar una parada' });

test.describe('visor de escritorio', () => {
  test.skip(({ isMobile }) => isMobile === true, 'en móvil son el buscador y las hojas');

  test('sin cabecera del sitio: el menú va en el buscador y «Entrar» arriba a la derecha', async ({ page }) => {
    await mockApi(page);
    await open(page);
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');

    await panelOf(page).getByRole('button', { name: 'Menú de TripMap' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Inicio', 'Explorar', 'Crear cuenta']);
    await expect(page.getByRole('menuitem', { name: 'Explorar' })).toHaveAttribute('href', '/#catalogo');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('con sesión, el menú y la cuenta llevan a todo lo que llevaba la cabecera', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await open(page);
    await panelOf(page).getByRole('button', { name: 'Menú de TripMap' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Inicio', 'Explorar', 'Nuevo viaje']);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Mis viajes', 'Mi cuenta', 'Salir']);
  });

  test('escribir filtra la lista, la X vacía, Esc cierra y Enter abre el primero', async ({ page }) => {
    await mockApi(page);
    await open(page);
    const panel = panelOf(page);

    await page.keyboard.press('/');
    await expect(searchOf(page)).toBeFocused();
    await expect(searchOf(page)).toHaveValue('');
    await searchOf(page).fill('foss');
    await expect(panel.getByRole('button', { name: /^Seljalandsfoss/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Kerið|^Cráter Kerið/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Siguiente parada/ })).toHaveCount(0);

    // En el campo, las flechas mueven el cursor y no la parada.
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/\?stop=thingvellir$/);

    await panel.getByRole('button', { name: 'Vaciar la búsqueda' }).click();
    await expect(searchOf(page)).toHaveValue('');
    await expect(searchOf(page)).toBeFocused();

    await searchOf(page).fill('zzz');
    await expect(panel.getByRole('status')).toHaveText('No hay ninguna parada con «zzz».');
    await page.keyboard.press('Escape');
    await expect(searchOf(page)).toHaveValue('');
    await expect(searchOf(page)).not.toBeFocused();
    await expect(panel.getByRole('heading', { level: 2, name: 'Caminando entre dos continentes' })).toBeVisible();
    // Esa Esc no saca además a la vista general, ni deja las flechas muertas.
    await expect(page.getByRole('button', { name: 'Vista general' })).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);

    await searchOf(page).fill('seljalands');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);
    await expect(searchOf(page)).toHaveValue('');
    await expect(panel.getByRole('heading', { level: 2 }).first()).toBeFocused();
  });

  test('un resultado se abre con el ratón, y salir del buscador lo cierra', async ({ page }) => {
    await mockApi(page);
    await open(page);
    const panel = panelOf(page);
    await searchOf(page).click();
    await panel.getByRole('button', { name: /^Seljalandsfoss/ }).click();
    await expect(page).toHaveURL(/\?stop=seljalandsfoss$/);

    await searchOf(page).fill('gull');
    await daysOf(page).getByRole('button', { name: 'Viaje' }).click();
    await expect(searchOf(page)).toHaveValue('');
    await expect(panel.getByRole('button', { name: /^Seguir en / })).toBeVisible();
  });

  test('los días llevan a su primera parada y el activo queda a la vista', async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, '?stop=keflavik');
    const days = daysOf(page);
    await expect(days.getByRole('button')).toHaveCount(11);
    await expect(page.getByRole('button', { name: 'Días siguientes' })).toHaveCount(0);
    await days.getByRole('button', { name: 'Día 2' }).click();
    await expect(days.getByRole('button', { name: 'Día 2' })).toHaveAttribute('aria-pressed', 'true');
    await days.getByRole('button', { name: 'Viaje' }).click();
    await expect(days.getByRole('button', { name: 'Viaje' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('si los días no caben hay flechas, y la rueda los desplaza', async ({ page }) => {
    await mockApi(page, { trip: thirtyDays });
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, '?stop=keflavik');
    const days = daysOf(page);
    const previous = page.getByRole('button', { name: 'Días anteriores' });
    const next = page.getByRole('button', { name: 'Días siguientes' });
    const left = () => days.evaluate((element) => element.scrollLeft);
    await expect(previous).toHaveAttribute('aria-disabled', 'true');

    await next.click();
    await expect.poll(left).toBeGreaterThan(100);
    await expect(previous).toHaveAttribute('aria-disabled', 'false');

    const before = await left();
    await days.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(left).toBeGreaterThan(before);

    // Ir a la última parada trae su día a la vista.
    for (let i = 0; i < 29; i++) await page.keyboard.press('ArrowRight');
    await expect(days.getByRole('button', { name: 'Día 30' })).toBeInViewport({ ratio: 0.99 });
    await expect(next).toHaveAttribute('aria-disabled', 'true');
  });

  test('con el foco en el mapa, arriba y abajo no desplazan el panel', async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page);
    const scroller = page.locator('#stop-panel-content');
    await page.locator('canvas.maplibregl-canvas').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
  });
});

test.describe('buscador de escritorio: teclado y lectura', () => {
  test.skip(({ isMobile }) => isMobile === true, 'en móvil es un diálogo');

  test('Esc cierra la búsqueda desde un resultado o la X, sin salir de la vista general', async ({ page }) => {
    await mockApi(page);
    await open(page);
    await page.getByRole('button', { name: 'Vista general' }).click();
    const title = panelOf(page).getByRole('heading', { level: 1 });

    for (const tabs of [1, 2]) {
      await searchOf(page).fill('foss');
      // El primer tabulador llega a la X y el segundo, al primer resultado.
      for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
      await expect(searchOf(page)).not.toBeFocused();
      await page.keyboard.press('Escape');
      await expect(searchOf(page)).toHaveValue('');
      await expect(title).toBeFocused();
      await expect(page.getByRole('button', { name: 'Vista general' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(/\?stop=thingvellir$/);
    }
  });

  test('con el foco en un resultado, ← y → no cambian de parada', async ({ page }) => {
    await mockApi(page);
    await open(page);
    await searchOf(page).fill('foss');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(searchOf(page)).toHaveValue('foss');
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
  });

  test('si «atrás» cambia la parada con el foco en el campo, Enter no hace nada', async ({ page }) => {
    await mockApi(page);
    await open(page);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await searchOf(page).focus();
    await page.goBack();
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
    await expect(searchOf(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panelOf(page).getByRole('heading', { level: 2, name: 'Caminando entre dos continentes' })).toBeVisible();
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
  });

  test('al cerrar la búsqueda el panel sigue por donde se leía', async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page);
    const scroller = page.locator('#stop-panel-content');
    const top = () => scroller.evaluate((element) => element.scrollTop);
    await scroller.evaluate((element) => element.scrollTo(0, 240));
    await searchOf(page).fill('foss');
    await expect.poll(top).toBe(0);
    await page.keyboard.press('Escape');
    await expect.poll(top).toBe(240);
  });
});
