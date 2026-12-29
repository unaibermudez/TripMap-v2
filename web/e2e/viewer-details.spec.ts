import { test, expect, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** Fecha en tarjetas y hoja, kilómetros por día, «Seguir en…» y sin conexión. */

const TOKEN = 'k3Zp0wQ8vN1mXa5RtYb7LcD2eFgH4jUiOsWx9VnBqMo';

/** Con cada tramo de 10 km, las sumas se leen de un vistazo. */
const geometry = {
  ...islandiaTripGeometry,
  features: islandiaTripGeometry.features.map((feature) => ({
    ...feature,
    properties: { ...feature.properties, distanceM: 10_000 },
  })),
};

const stops = islandiaTripView.itinerary.chapters.flatMap((chapter) => chapter.stops);
const stopNumber = (slug: string) => stops.findIndex((stop) => stop.slug === slug) + 1;
const hasLeg = new Set(geometry.features.map((feature) => feature.properties.stopId));
const carKm = (day?: number) =>
  10 * stops.filter((stop) => stop.arrivalMode === 'car' && hasLeg.has(stop.id) && (day === undefined || stop.dayStart === day)).length;

async function mockApi(page: Page, view: object = islandiaTripView): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill({ status: 204 });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: view });
    if (path === `/public/shared/${TOKEN}`) return route.fulfill({ json: { ...view, visibility: 'LINK' } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: geometry });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
}

const cards = (page: Page) => page.getByRole('navigation', { name: 'Paradas del viaje' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Detalle de la parada' });
const activeCard = (page: Page) => cards(page).locator('[aria-current="true"]');
const start = (page: Page) => page.getByRole('button', { name: 'Empezar el viaje' });
const resume = (page: Page) => page.getByRole('button', { name: /^Seguir en / });
const nextStop = (page: Page) => page.keyboard.press('ArrowRight');
const atStop = (page: Page, slug: string) => expect(page).toHaveURL(new RegExp(`\\?stop=${slug}$`));
const savedKeys = (page: Page) =>
  page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith('tripmap_stop')));

/** El primer contexto WebGL con SwiftShader puede tardar: se espera como en layout.spec. */
async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(start(page).or(cards(page)).or(panel(page)).first()).toBeVisible({ timeout: 30_000 });
}

/** Nada recortado: el texto cabe entero en su caja. */
const fits = (locator: Locator) => expect.poll(() => locator.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

test.describe('la fecha de la parada', () => {
  for (const [name, startDate, day] of [
    ['con fecha de inicio', islandiaTripView.startDate, 'Vie 1 may'],
    ['sin fecha de inicio', null, 'Día 3'],
  ] as const) {
    test(`${name}, dice «${day}» donde se lee la parada`, async ({ page, isMobile }) => {
      await mockApi(page, { ...islandiaTripView, startDate });
      const stop = stops.find((candidate) => candidate.dayStart === 3 && (candidate.dayEnd ?? 3) === 3);
      if (stop === undefined) throw new Error('La semilla no tiene paradas de un solo día el día 3.');
      const position = `${stopNumber(stop.slug)}`;
      await open(page, `/t/islandia-2026?stop=${stop.slug}`);

      if (isMobile) {
        await page.setViewportSize({ width: 360, height: 640 });
        const line = activeCard(page).getByText(`${day} · ${position} de ${stops.length}`, { exact: true });
        await expect(line).toBeVisible();
        await fits(line);
        await activeCard(page).click();
      }
      await expect(panel(page).getByText(`${day} · parada ${position} de ${stops.length}`, { exact: true })).toBeVisible();
    });
  }
});

test.describe('kilómetros por día', () => {
  test('cada día de la lista dice lo que se conduce y el resumen, el total', async ({ page, isMobile }) => {
    await mockApi(page);
    await open(page, '/t/islandia-2026');
    if (isMobile) await page.setViewportSize({ width: 360, height: 640 });

    const summary = page.getByText(new RegExp(`paradas · ${carKm()} km en coche$`));
    await expect(summary).toBeVisible();
    await fits(summary);
    await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: `Día 2 · ${carKm(2)} km en coche` })).toHaveCount(1);
  });

  test('un día sin tramos en coche no enseña cifra', async ({ page }) => {
    const chapters = islandiaTripView.itinerary.chapters.map((chapter) => ({
      ...chapter,
      stops: chapter.stops.map((stop) => (stop.dayStart === 2 ? { ...stop, arrivalMode: 'foot' as const } : stop)),
    }));
    await mockApi(page, { ...islandiaTripView, itinerary: { chapters } });
    await open(page, '/t/islandia-2026');

    await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: `Día 3 · ${carKm(3)} km en coche` })).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Día 2' }).getByRole('heading')).not.toContainText('en coche');
  });
});

test.describe('seguir donde se dejó', () => {
  test.beforeEach(({ page }) => mockApi(page));

  test('la portada ofrece la última parada vista, y un ?stop= manda', async ({ page }) => {
    await open(page, '/t/islandia-2026');
    await expect(resume(page)).toHaveCount(0);
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await atStop(page, 'gullfoss');

    await open(page, '/t/islandia-2026');
    await expect(start(page)).toBeVisible();
    await page.getByRole('button', { name: 'Seguir en Gullfoss' }).click();
    await atStop(page, 'gullfoss');

    await open(page, '/t/islandia-2026?stop=thingvellir');
    await atStop(page, 'thingvellir');
    await expect(resume(page)).toHaveCount(0);
    expect(await savedKeys(page)).toEqual(['tripmap_stop:t:islandia-2026']);
  });

  test('una parada guardada que ya no existe se ignora', async ({ page }) => {
    await open(page, '/t/islandia-2026');
    await page.evaluate(() => window.localStorage.setItem('tripmap_stop:t:islandia-2026', 'gullfoss'));
    await open(page, '/t/islandia-2026');
    await expect(resume(page)).toHaveCount(1);

    await page.evaluate(() => window.localStorage.setItem('tripmap_stop:t:islandia-2026', 'borrada'));
    await open(page, '/t/islandia-2026');
    await expect(start(page)).toBeVisible();
    await expect(resume(page)).toHaveCount(0);
  });

  test('con el almacenamiento bloqueado, el visor sigue igual', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('Bloqueado', 'SecurityError');
        },
      });
    });
    await open(page, '/t/islandia-2026');
    await start(page).click();
    await nextStop(page);
    await atStop(page, stops[1]?.slug ?? '');
    // Sin poder guardar, se sigue ofreciendo mientras dure la visita.
    await page.goBack();
    await page.goBack();
    await expect(start(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('en un enlace secreto no se guarda nada', async ({ page }) => {
    // El mismo viaje por su enlace público sí deja la marca, y es la única que queda.
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect.poll(() => savedKeys(page)).toEqual(['tripmap_stop:t:islandia-2026']);
    await open(page, `/s/${TOKEN}`);
    await start(page).click();
    await nextStop(page);
    await atStop(page, stops[1]?.slug ?? '');
    expect(await savedKeys(page)).toEqual(['tripmap_stop:t:islandia-2026']);
    expect(await page.evaluate(() => window.localStorage.getItem('tripmap_stop:t:islandia-2026'))).toBe('gullfoss');

    await open(page, `/s/${TOKEN}`);
    await expect(start(page)).toBeVisible();
    await expect(resume(page)).toHaveCount(0);
  });
});

const NOTICE = 'Sin conexión. No recargues: el relato sigue aquí';
const notice = (page: Page) => page.getByText(NOTICE);

/** La píldora no pisa nada de lo que se usa. */
async function expectClear(page: Page, others: Locator[]): Promise<void> {
  const pill = await notice(page).boundingBox();
  if (pill === null) throw new Error('No hay píldora.');
  for (const other of others) {
    for (const element of await other.all()) {
      const box = await element.boundingBox();
      if (box === null) continue;
      const overlaps =
        pill.x < box.x + box.width && box.x < pill.x + pill.width && pill.y < box.y + box.height && box.y < pill.y + pill.height;
      expect(overlaps, `${await element.evaluate((node) => node.outerHTML.slice(0, 80))}`).toBe(false);
    }
  }
}

test.describe('sin conexión', () => {
  test.beforeEach(({ page }) => mockApi(page));

  test('avisa al irse la red, sin tapar nada, y se va al volver', async ({ page, context, isMobile }) => {
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeAttached({ timeout: 30_000 });
    await expect(notice(page)).toHaveCount(0);

    await context.setOffline(true);
    await expect(notice(page)).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: NOTICE })).toHaveCount(1);
    const map = [page.locator('.maplibregl-ctrl-attrib'), page.locator('[data-map-controls] button')];
    if (isMobile) {
      for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
        await page.setViewportSize(size);
        await expectClear(page, [...map, activeCard(page), page.getByRole('button', { name: /^Día / })]);
      }
      // A altura completa no cabe junto a la atribución: se anuncia, pero no se pinta.
      await activeCard(page).click();
      await page.getByRole('button', { name: 'Ampliar el relato' }).click();
      const region = page.getByRole('status').filter({ hasText: NOTICE });
      await expect.poll(async () => (await region.boundingBox())?.width).toBe(1);
    } else {
      await expectClear(page, [...map, panel(page), page.getByRole('button', { name: /^Día / })]);
    }

    await context.setOffline(false);
    await expect(notice(page)).toHaveCount(0);
  });

  test('avisa si las teselas no llegan aunque el navegador se crea conectado', async ({ page }) => {
    await page.route('**/*arcgisonline.com/**', (route) => route.abort('internetdisconnected'));
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect(notice(page)).toBeVisible({ timeout: 30_000 });

    await page.unroute('**/*arcgisonline.com/**');
    await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ status: 404 }));
    await expect(notice(page)).toHaveCount(0, { timeout: 15_000 });
  });

  test('una foto que no llega avisa; una que no existe, no', async ({ page }) => {
    let missing = true;
    let asked = 0;
    await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ status: 404 }));
    await page.route('**/*.{jpg,jpeg,webp}', (route) => {
      asked++;
      return missing ? route.fulfill({ status: 404 }) : route.abort('internetdisconnected');
    });
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect.poll(() => asked, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    await expect(notice(page)).toHaveCount(0);

    missing = false;
    await nextStop(page);
    await expect(notice(page)).toBeVisible();
  });
});
