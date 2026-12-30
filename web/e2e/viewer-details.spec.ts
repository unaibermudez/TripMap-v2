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

test.describe('seguir donde se dejó al cargar', () => {
  test('recargar o abrir la primera parada no pisa la guardada', async ({ page }) => {
    await mockApi(page);
    await open(page, '/t/islandia-2026?stop=gullfoss');
    // Navegar antes de que se guarde la perdería.
    await expect.poll(() => savedKeys(page)).toHaveLength(1);
    const first = stops[0]?.slug ?? '';
    await open(page, `/t/islandia-2026?stop=${first}`);
    await page.reload();
    await expect(cards(page).or(panel(page)).first()).toBeVisible({ timeout: 30_000 });

    await open(page, '/t/islandia-2026');
    await expect(resume(page)).toHaveText(/Gullfoss/);
  });
});

test.describe('la fecha de la parada', () => {
  for (const [name, startDate, day, written] of [
    ['con fecha de inicio', islandiaTripView.startDate, 'Vie 1 may', 'Viernes 1 de mayo'],
    ['sin fecha de inicio', null, 'Día 3', undefined],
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
      await expect(panel(page).getByText(`Día 3, parada ${position} de ${stops.length}`, { exact: true })).toBeVisible();
      // La fecha escrita, una sola vez; sin fecha de inicio, solo la línea del día.
      const dates = panel(page).getByText(/^\S+ \d+ de (abril|mayo)$/);
      if (written === undefined) await expect(dates).toHaveCount(0);
      else await expect(dates).toHaveText([written]);
    });
  }

  test('la parada dice de dónde se viene, entero aunque ocupe dos líneas', async ({ page, isMobile }) => {
    await mockApi(page);
    const index = stops.findIndex((stop) => stop.slug === 'jokulsarlon');
    const previous = stops[index - 1];
    if (previous === undefined) throw new Error('La semilla no tiene Jökulsárlón con parada anterior.');
    await open(page, '/t/islandia-2026?stop=jokulsarlon');
    if (isMobile) {
      await page.setViewportSize({ width: 360, height: 640 });
      await activeCard(page).click();
    }
    const line = panel(page).getByText(`10 km en coche desde ${previous.name}`, { exact: true });
    await expect(line).toBeVisible();
    await fits(line);
  });

  test('la primera parada no viene de ningún sitio', async ({ page, isMobile }) => {
    await mockApi(page);
    await open(page, `/t/islandia-2026?stop=${stops[0]?.slug}`);
    if (isMobile) await activeCard(page).click();

    await expect(panel(page).getByText(`Día 1, parada 1 de ${stops.length}`, { exact: true })).toBeVisible();
    await expect(panel(page).getByText(/ desde /)).toHaveCount(0);
  });

  test('la lista encabeza cada día con su fecha y dice los kilómetros entre paradas', async ({ page }) => {
    await mockApi(page);
    await open(page, '/t/islandia-2026');

    const day = page.getByRole('region', { name: 'Día 2', exact: true });
    await expect(day.getByRole('heading', { level: 2 })).toHaveAccessibleName(new RegExp(`^Jueves 30 de abril Día 2 · ${carKm(2)} km en coche`));
    const byCar = stops.filter((stop) => stop.dayStart === 2 && stop.arrivalMode === 'car' && hasLeg.has(stop.id));
    await expect(day.getByText('10 km en coche', { exact: true })).toHaveCount(byCar.length);
  });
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

  test('con un tramo en coche sin ruta dice «al menos», y cabe', async ({ page, isMobile }) => {
    await mockApi(page);
    const missing = stops.find((stop) => stop.dayStart === 2 && stop.arrivalMode === 'car' && hasLeg.has(stop.id));
    await page.route('**/geometry', (route) =>
      route.fulfill({ json: { ...geometry, features: geometry.features.filter((feature) => feature.properties.stopId !== missing?.id) } }),
    );
    await open(page, '/t/islandia-2026');
    const total = `al menos ${carKm() - 10} km en coche`;
    await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: `Día 2 · al menos ${carKm(2) - 10} km en coche` })).toHaveCount(1);
    const summary = page.getByText(`paradas · ${total}`);
    await expect(summary).toBeVisible();
    if (!isMobile) return;

    await page.setViewportSize({ width: 360, height: 640 });
    await fits(summary);
    // En una ventana baja va en una línea: sin las paradas, para que entre la cifra.
    await page.setViewportSize({ width: 360, height: 560 });
    const short = page.getByText(`días · ${total}`);
    await expect(short).toBeVisible();
    await fits(short);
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

  test('salir de la portada sin elegir parada no pisa la guardada', async ({ page, isMobile }) => {
    test.skip(isMobile, '«Centrar en la parada actual» en la portada es del escritorio.');
    await open(page, '/t/islandia-2026?stop=gullfoss');
    // Navegar antes de que se guarde la perdería.
    await expect.poll(() => savedKeys(page)).toHaveLength(1);
    await open(page, '/t/islandia-2026');
    await page.getByRole('button', { name: 'Centrar en la parada actual' }).click();
    await atStop(page, stops[0]?.slug ?? '');
    await open(page, '/t/islandia-2026');
    await expect(page.getByRole('button', { name: 'Seguir en Gullfoss' })).toBeVisible();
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
        // Al cambiar de alto, los botones del mapa van a su sitio con la transición de `--sheet-h`.
        await expect(() => expectClear(page, [...map, activeCard(page), page.getByRole('button', { name: /^Día / })])).toPass();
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

  test('un host ajeno caído, con el nuestro vivo, no avisa', async ({ page }) => {
    let asked = 0;
    await page.route('**/*arcgisonline.com/**', (route) => {
      asked++;
      return route.abort('internetdisconnected');
    });
    const probe = page.waitForResponse((response) => response.request().method() === 'HEAD' && response.url().endsWith('/favicon-32.png'), {
      timeout: 30_000,
    });
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await probe;
    expect(asked).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(notice(page)).toHaveCount(0);
  });

  test('sin respuesta de fuera ni de nuestro origen avisa, y se quita al volver', async ({ page }) => {
    const tiles = '**/*arcgisonline.com/**';
    const own = '**/favicon-32.png';
    await page.route(tiles, (route) => route.abort('internetdisconnected'));
    await page.route(own, (route) => route.abort('internetdisconnected'));
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect(notice(page)).toBeVisible({ timeout: 30_000 });

    // Vuelve el nuestro: basta con eso, aunque el ajeno siga caído.
    await page.unroute(own);
    await expect(notice(page)).toHaveCount(0, { timeout: 30_000 });
  });

  test('una foto que no llega, sin nuestro origen, avisa; con él, no', async ({ page }) => {
    let down = false;
    let asked = 0;
    await page.route('**/*arcgisonline.com/**', (route) => route.fulfill({ status: 404 }));
    await page.route('**/favicon-32.png', (route) => (down ? route.abort('internetdisconnected') : route.continue()));
    await page.route('**/*.{jpg,jpeg,webp}', (route) => {
      asked++;
      return route.abort('internetdisconnected');
    });
    await open(page, '/t/islandia-2026?stop=gullfoss');
    await expect.poll(() => asked, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(notice(page)).toHaveCount(0);

    down = true;
    await nextStop(page);
    await expect(notice(page)).toBeVisible();
  });

});

test.describe('el autor en la portada del viaje', () => {
  test('su enlace mide 44 px y no pisa el título', async ({ page }) => {
    await mockApi(page, { ...islandiaTripView, authorUsername: 'ana', authorDisplayName: 'Ana Pérez' });
    await open(page, '/t/islandia-2026');
    const title = await page.getByRole('heading', { level: 1 }).boundingBox();
    const link = await page.getByRole('link', { name: /Ana Pérez/ }).boundingBox();
    if (title === null || link === null) throw new Error('sin título o sin autor');
    expect(link.height).toBeGreaterThanOrEqual(44);
    expect(link.y).toBeGreaterThanOrEqual(title.y + title.height);
  });
});
