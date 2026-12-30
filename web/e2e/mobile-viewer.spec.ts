import { test as base, expect, type Locator, type Page } from '@playwright/test';
import dolomitas from '../../api/src/main/resources/seed/dolomitas-5-dias.json' with { type: 'json' };
import type { TripGeometry, TripView } from '../src/api/client';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';
import { tripFromApi } from '../src/lib/apiTrip';
import { cameraPadding, overviewFitPadding, OVERVIEW_MAX_ZOOM } from '../src/lib/layout';
import { legGeometries, tripBounds } from '../src/lib/route';

/** El visor en móvil: el buscador, los días, la hoja del viaje y las ventanas bajas. */
const oneDay = structuredClone(islandiaTripView);
oneDay.slug = 'un-dia';
for (const chapter of oneDay.itinerary.chapters) {
  for (const stop of chapter.stops) {
    stop.dayStart = 1;
    stop.dayEnd = null;
  }
}

/** La plantilla de Dolomitas, un viaje pequeño, con un enlace largo en la primera parada. */
const LINK = `https://example.com/${'a'.repeat(80)}`;
const smallTrip = {
  ...islandiaTripView,
  slug: 'dolomitas',
  title: dolomitas.trip.title,
  description: dolomitas.trip.description,
  idea: true,
  startDate: null,
  itinerary: {
    chapters: dolomitas.itinerary.chapters.map((chapter, c) => ({
      ...chapter,
      id: `c${c}`,
      stops: chapter.stops.map((stop, s) => (c === 0 && s === 0 ? { ...stop, body: `${stop.body}\n\n${LINK}` } : stop)),
    })),
  },
} as unknown as TripView;
const noRoads: TripGeometry = { type: 'FeatureCollection', features: [] };

/** Un viaje de norte a sur, con la forma contraria a la de la pantalla libre. */
const tallTrip = structuredClone(islandiaTripView);
tallTrip.slug = 'alto';
tallTrip.itinerary.chapters
  .flatMap((chapter) => chapter.stops)
  .forEach((stop, i) => {
    stop.coords = [-19 - (i % 3) * 0.4, 66 - i * 0.15];
  });

async function mockApi(page: Page, signedIn = false): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') {
      return signedIn
        ? route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } })
        : route.fulfill({ status: 204 });
    }
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/public/trips/dolomitas') return route.fulfill({ json: smallTrip });
    if (path === '/public/trips/dolomitas/geometry') return route.fulfill({ json: noRoads });
    if (path === '/public/trips/alto/geometry') return route.fulfill({ json: noRoads });
    if (path === '/public/trips/alto') return route.fulfill({ json: tallTrip });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: islandiaTripView });
    if (path === '/public/trips/un-dia') return route.fulfill({ json: oneDay });
    return route.fulfill({ status: 404, json: { status: 404 } });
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

test.skip(({ isMobile }) => !isMobile, 'Es el visor de móvil.');

const searchButton = (page: Page) => page.getByRole('button', { name: 'Buscar en Islandia' });
const search = (page: Page) => page.getByRole('dialog', { name: 'Buscar una parada' });
const days = (page: Page) => page.getByRole('navigation', { name: 'Días del viaje' });
const sheet = (page: Page) => page.getByRole('region', { name: 'Islandia' });
const card = (page: Page, name: string) => page.getByRole('button', { name: `Abrir el relato de ${name}` });
const historyLength = (page: Page) => page.evaluate(() => window.history.length);

async function open(page: Page, query = '?stop=thingvellir', signedIn = false): Promise<void> {
  await mockApi(page, signedIn);
  await page.goto(`/t/islandia-2026${query}`);
  // Con SwiftShader, el primer contexto WebGL bloquea el hilo más que el plazo
  // de una aserción: lo primero que se espera tiene margen.
  await expect(searchButton(page)).toBeVisible({ timeout: 30_000 });
}

test('sin cabecera ni placas, el mapa ocupa la ventana y todo se toca en 44 px', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Capítulos' })).toHaveCount(0);
  const map = await page.locator('canvas.maplibregl-canvas').boundingBox();
  expect(map?.y).toBe(0);
  expect(map?.height).toBeCloseTo(page.viewportSize()?.height ?? 0, 0);

  for (const control of [
    page.getByRole('button', { name: 'Menú de TripMap' }),
    searchButton(page),
    page.getByRole('link', { name: 'Entrar' }),
    days(page).getByRole('button', { name: 'Viaje' }),
    days(page).getByRole('button', { name: 'Día 1', exact: true }),
  ]) {
    const box = await control.boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(44);
  }
});

test('el menú trae la navegación, no se corta y Esc devuelve el foco sin salir de la vista', async ({ page }) => {
  await open(page);
  await days(page).getByRole('button', { name: 'Viaje' }).click();
  const button = page.getByRole('button', { name: 'Menú de TripMap' });
  await button.click();
  const menu = page.getByRole('menu', { name: 'Menú de TripMap' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Inicio', 'Explorar', 'Crear cuenta']);
  const box = await menu.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(sheet(page)).toBeVisible();
});

test('con sesión, el avatar abre el menú de cuenta', async ({ page }) => {
  await open(page, '?stop=thingvellir', true);
  await expect(page.getByRole('link', { name: 'Entrar' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Mis viajes', 'Editar perfil', 'Mi cuenta', 'Salir']);
});

test('con la letra del navegador al 200 % el botón de cuenta cabe en la barra', async ({ page }) => {
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');
  // La barra mide 52 px desde los 12: el botón tiene que quedar dentro, y a 100 % seguir en 44.
  for (const [size, side] of [
    [16, 44],
    [32, 50],
  ] as const) {
    await session.send('Page.setFontSizes', { fontSizes: { standard: size } });
    for (const signedIn of [true, false]) {
      await page.unrouteAll();
      await open(page, '?stop=thingvellir', signedIn);
      const account = signedIn ? page.getByRole('button', { name: 'Cuenta', exact: true }) : page.getByRole('link', { name: 'Entrar' });
      const box = await account.boundingBox();
      expect(box?.height).toBe(side);
      expect(box?.y).toBeGreaterThanOrEqual(12);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(12 + 52);
    }
  }
});

test('en la vista general la parada más al sur queda por encima de la atribución', async ({ page }) => {
  const size = { width: 390, height: 844 };
  await page.setViewportSize(size);
  await mockApi(page);
  await page.goto('/t/alto');
  await expect(page.locator('[data-trip-layers]')).toBeAttached({ timeout: 30_000 });

  // Con un viaje de norte a sur manda el alto: la última parada cae en el borde de abajo del encuadre.
  const { trip } = tripFromApi(tallTrip, noRoads);
  const [west, south, east, north] = tripBounds(trip, legGeometries(trip, {}));
  const padding = overviewFitPadding(size, cameraPadding(size, { isOverview: true, isPanelOpen: false, isIntro: true, tripSheet: 'half' }));
  const free = { width: size.width - padding.left - padding.right, height: size.height - padding.top - padding.bottom };
  const [left, bottom] = mercator([west, south]);
  const [right, top] = mercator([east, north]);
  const scale = Math.min(free.width / (right - left), free.height / (bottom - top), 512 * 2 ** OVERVIEW_MAX_ZOOM);
  const target = trip.stops.reduce((a, b) => (b.coords[1] < a.coords[1] ? b : a));
  const [x, y] = mercator(target.coords);
  const point = {
    x: padding.left + free.width / 2 + (x - (left + right) / 2) * scale,
    y: padding.top + free.height / 2 + (y - (top + bottom) / 2) * scale,
  };

  const attribution = page.locator('.maplibregl-ctrl-attrib');
  await expect(attribution.getByRole('link', { name: 'Esri' })).toBeVisible();
  const box = await attribution.boundingBox();
  if (box === null) throw new Error('sin atribución');
  // Bajo el marcador, 10 px de radio.
  expect(point.y + 10).toBeLessThanOrEqual(box.y);
  // Y ahí está de verdad: tocarla lleva a ella.
  await expect(async () => {
    await page.mouse.click(point.x, point.y);
    await expect(page).toHaveURL(new RegExp(`stop=${target.id}$`), { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
});

test('un día lleva a su primera parada y queda marcado y a la vista', async ({ page }) => {
  await open(page);
  const chips = days(page);
  await expect(chips.getByRole('button', { name: 'Día 2', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const last = chips.getByRole('button').last();
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page).not.toHaveURL(/thingvellir/);

  await chips.getByRole('button', { name: 'Viaje' }).click();
  await expect(chips.getByRole('button', { name: 'Viaje' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page)).toBeVisible();
});

/** Web Mercator en fracciones del mundo, como la cámara. */
function mercator([lng, lat]: readonly [number, number]): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

test('un viaje pequeño llena en la portada el hueco entre los días y la hoja', async ({ page }) => {
  const size = { width: 390, height: 844 };
  await page.setViewportSize(size);
  await mockApi(page);
  await page.goto('/t/dolomitas');
  await expect(page.locator('[data-trip-layers]')).toBeAttached({ timeout: 30_000 });

  // Dónde tiene que caer cada parada si el viaje llena el hueco: se toca la del
  // extremo oeste, que con el mapa alejado no estaría ahí.
  const { trip } = tripFromApi(smallTrip, noRoads);
  const [west, south, east, north] = tripBounds(trip, legGeometries(trip, {}));
  const padding = overviewFitPadding(size, cameraPadding(size, { isOverview: true, isPanelOpen: false, isIntro: true, tripSheet: 'half' }));
  const free = { width: size.width - padding.left - padding.right, height: size.height - padding.top - padding.bottom };
  const [left, bottom] = mercator([west, south]);
  const [right, top] = mercator([east, north]);
  const scale = Math.min(free.width / (right - left), free.height / (bottom - top), 512 * 2 ** OVERVIEW_MAX_ZOOM);
  const target = trip.stops.reduce((a, b) => (b.coords[0] < a.coords[0] ? b : a));
  const [x, y] = mercator(target.coords);
  expect((right - left) * scale).toBeGreaterThan(free.width * 0.8);

  await expect(async () => {
    await page.mouse.click(
      padding.left + free.width / 2 + (x - (left + right) / 2) * scale,
      padding.top + free.height / 2 + (y - (top + bottom) / 2) * scale,
    );
    await expect(page).toHaveURL(new RegExp(`stop=${target.id}$`), { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
});

test('a 320 px no se corta «Empezar el viaje» ni un enlace largo se sale de la hoja', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApi(page);
  await page.goto('/t/dolomitas');
  const start = page.getByRole('button', { name: 'Empezar el viaje' });
  await expect(start).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Más opciones' })).toBeInViewport({ ratio: 1 });
  expect(await start.locator('span').evaluate((span) => span.scrollWidth - span.clientWidth)).toBe(0);

  await start.click();
  await card(page, 'Lago di Braies').click();
  await expect(page.getByText(LINK)).toBeAttached();
  expect(await page.locator('#stop-panel-content').evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0);
});

test('con un solo día no hay fila de días', async ({ page }) => {
  await mockApi(page);
  await page.goto('/t/un-dia?stop=thingvellir');
  await expect(page.getByRole('button', { name: /^Buscar en / })).toBeVisible({ timeout: 30_000 });
  await expect(days(page)).toHaveCount(0);
});

test('la búsqueda filtra sin tildes y elegir lleva a la parada con su tarjeta', async ({ page }) => {
  await open(page);
  const before = await historyLength(page);
  await searchButton(page).click();
  const field = search(page).getByRole('searchbox', { name: 'Buscar una parada' });
  await expect(field).toBeFocused();
  // Modal: lo de detrás queda inerte.
  await page.getByRole('button', { name: /^Cambiar a / }).evaluate((button) => (button as HTMLElement).focus());
  await expect(field).toBeFocused();
  await expect(search(page).getByRole('heading', { level: 2 }).first()).toContainText('Día 1');
  await expect(search(page).locator('img').first()).toHaveAttribute('loading', 'lazy');

  // Con las flechas se mueve el cursor, no la parada.
  await field.fill('zzz');
  await page.keyboard.press('ArrowLeft');
  await expect(search(page).getByRole('status')).toHaveText('No hay ninguna parada con «zzz».');
  await expect(page).toHaveURL(/\?stop=thingvellir$/);

  await field.fill('SKOGA');
  await search(page).getByRole('button', { name: /^Skógafoss/ }).click();
  await expect(search(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\?stop=skogafoss$/);
  await expect(card(page, 'Skógafoss')).toBeFocused();
  expect(await historyLength(page)).toBe(before + 1);

  await page.goBack();
  await expect(page).toHaveURL(/\?stop=thingvellir$/);
});

test('la búsqueda se cierra con la flecha, con Esc y con «atrás», y devuelve el foco', async ({ page }) => {
  await open(page);
  const closers: [string, () => Promise<unknown>][] = [
    ['flecha', () => page.getByRole('button', { name: 'Cerrar la búsqueda' }).click()],
    ['Esc', () => page.keyboard.press('Escape')],
    ['atrás', () => page.goBack()],
  ];
  // Desde la vista general: cerrar no puede sacar de ella.
  await days(page).getByRole('button', { name: 'Viaje' }).click();
  for (const [how, closeIt] of closers) {
    await searchButton(page).click();
    await search(page).getByRole('searchbox').fill('foss');
    await closeIt();
    await expect(search(page), how).toHaveCount(0);
    await expect(searchButton(page), how).toBeFocused();
    await expect(sheet(page), how).toBeVisible();
    await expect(page, how).toHaveURL(/\?stop=thingvellir$/);
  }
});

test('girar a ancho de escritorio con la búsqueda abierta no deja el teclado sin paradas', async ({ page }) => {
  await open(page);
  await searchButton(page).click();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(search(page)).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\?stop=gullfoss$/);
});

test('recargar con la búsqueda abierta no deja un «atrás» sin efecto', async ({ page }) => {
  await open(page, '?stop=thingvellir');
  await days(page).getByRole('button', { name: 'Día 1', exact: true }).click();
  await expect(page).toHaveURL(/\?stop=keflavik$/);
  await searchButton(page).click();
  await page.reload();
  await expect(searchButton(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.history.state?.search ?? false)).toBe(false);
  await expect(page).toHaveURL(/\?stop=keflavik$/);
  await page.goBack();
  await expect(page).toHaveURL(/\?stop=thingvellir$/);
});

test('la portada y «atrás»: la hoja se recoge, se amplía y el foco no se pierde', async ({ page }) => {
  await open(page, '');
  const grabber = (name: string) => page.getByRole('button', { name: `${name} la ficha del viaje` });
  const height = async () => (await sheet(page).boundingBox())?.height ?? 0;
  const half = await height();
  await expect(sheet(page)).toContainText(/11 días · 30 paradas · [\d.]+ km en coche/);
  await expect(sheet(page)).toContainText('29 abr – 9 may 2026 · 6 capítulos');

  await grabber('Ampliar').click();
  await expect.poll(height).toBeGreaterThan(half + 100);
  await grabber('Reducir').click();
  await expect.poll(height).toBeCloseTo(half, 0);

  // Arrastrando hacia abajo se queda en la cabecera.
  // Espera a que acabe de encajar: el asa se mueve con la hoja.
  await grabber('Ampliar').hover();
  const box = await grabber('Ampliar').boundingBox();
  if (box === null) throw new Error('sin asa');
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + half, { steps: 5 });
  await page.mouse.up();
  await expect.poll(height).toBeCloseTo(100, 0);
  await expect(page.getByRole('button', { name: 'Empezar el viaje' })).toBeHidden();
  await grabber('Ampliar').click();

  await page.getByRole('button', { name: 'Empezar el viaje' }).click();
  await expect(card(page, 'Aeropuerto de Keflavík')).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Islandia' })).toBeFocused();
  expect(new URL(page.url()).search).toBe('');
});

/** La hoja del viaje recién abierta: se ve mapa, y se llega a lo de arriba y a su acción. */
async function expectTripSheetOpen(page: Page, action: Locator): Promise<void> {
  // Tras reducirla encaja con una transición: `hover` espera a que se quede quieta.
  await page.getByRole('button', { name: 'Ampliar la ficha del viaje' }).hover();
  await expectReachable(action);
  await expectReachable(searchButton(page));
  await expectReachable(days(page).getByRole('button', { name: 'Viaje' }));
  await expectReachable(days(page).getByRole('button', { name: 'Día 1', exact: true }));
  for (const button of roundButtons(page)) await expectReachable(button);
  await expectReachable(page.getByRole('button', { name: 'Ampliar la ficha del viaje' }));
  const sheetBox = await sheet(page).boundingBox();
  const attribution = await page.locator('.maplibregl-ctrl-attrib').boundingBox();
  const chips = await days(page).boundingBox();
  if (sheetBox === null || attribution === null || chips === null) throw new Error('faltan cajas');
  expect(attribution.y + attribution.height).toBeLessThanOrEqual(sheetBox.y + 1);
  expect(attribution.y).toBeGreaterThanOrEqual(chips.y + chips.height);
}

/** Dentro de la ventana y sin nada encima en sus esquinas. */
async function expectReachable(control: Locator): Promise<void> {
  await expect(control).toBeInViewport({ ratio: 1 });
  // La hoja encaja con una transición, y hasta que acaba puede haber algo encima.
  await control.evaluate(async () => {
    const transitions = () => document.getAnimations().filter((animation) => animation instanceof CSSTransition);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    while (transitions().length > 0) await Promise.allSettled(transitions().map((animation) => animation.finished));
  });
  const covered = await control.evaluate((element) => {
    const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
    const points = [
      [left + width / 2, top + height / 2],
      [left + width / 2, top + 4],
      [left + width / 2, bottom - 4],
      [left + 6, top + height / 2],
      [right - 6, top + height / 2],
    ] as const;
    return points.some(([x, y]) => !element.contains(document.elementFromPoint(x, y)));
  });
  expect(covered).toBe(false);
}

const roundButtons = (page: Page) => [page.getByRole('button', { name: /^Cambiar a / })];

for (const [width, height] of [[360, 640], [390, 844], [360, 560], [375, 553], [667, 375]] as const) {
  test(`a ${width}×${height} ni los botones ni las hojas se salen o se tapan`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const button of roundButtons(page)) await expectReachable(button);
    await expectReachable(searchButton(page));

    const low = height < 584;
    await card(page, 'Þingvellir').click();
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await expect(panel).toBeVisible();
    // El relato tiene sitio y la navegación no se sale.
    expect((await page.locator('#stop-panel-content').boundingBox())?.height ?? 0).toBeGreaterThan(120);
    await expectReachable(panel.getByRole('button', { name: 'Siguiente parada: Gullfoss' }));
    await expectReachable(panel.getByRole('button', { name: 'Cerrar el relato' }));
    if (low) {
      // La de la parada abre completa: lo que tapa se esconde y no hay asa que amplíe.
      await expect(searchButton(page)).toBeHidden();
      await expect(page.getByRole('button', { name: /^Cambiar a / })).toBeHidden();
      await expect(page.getByRole('button', { name: /^(Ampliar|Reducir) el relato$/ })).toHaveCount(0);
    } else {
      for (const button of roundButtons(page)) await expectReachable(button);
    }
    await panel.getByRole('button', { name: 'Cerrar el relato' }).click();

    await days(page).getByRole('button', { name: 'Viaje' }).click();
    await expectTripSheetOpen(page, page.getByRole('button', { name: 'Seguir en Þingvellir' }));
  });

  test(`a ${width}×${height} la portada abre con el buscador, los días y las acciones a mano`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '', true);
    const start = page.getByRole('button', { name: 'Empezar el viaje' });
    await expectTripSheetOpen(page, start);
    await expectReachable(page.getByRole('button', { name: 'Cuenta', exact: true }));

    if (height < 584) {
      // Compacta: título, resumen y acciones; el asa la despliega entera.
      await expect(sheet(page)).toContainText('11 días · 30 paradas');
      await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveCount(0);
      await page.getByRole('button', { name: 'Ampliar la ficha del viaje' }).click();
      await expect(sheet(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
      await expect(searchButton(page)).toBeHidden();
      await page.getByRole('button', { name: 'Reducir la ficha del viaje' }).click();
      await expectTripSheetOpen(page, start);
    }
    await start.click();
    await expect(card(page, 'Aeropuerto de Keflavík')).toBeFocused();
  });
}

test('tocar la tarjeta recién deslizada abre su relato sin esperar', async ({ page }) => {
  await mockApi(page);
  const [first, second] = islandiaTripView.itinerary.chapters.flatMap((chapter) => chapter.stops);
  if (first === undefined || second === undefined) throw new Error('Faltan paradas');
  await page.goto(`/t/islandia-2026?stop=${first.slug}`);
  const carousel = page.getByTestId('stop-carousel');
  await expect(page.getByRole('button', { name: `Abrir el relato de ${first.name}` })).toBeVisible({ timeout: 30_000 });
  // En el mismo turno: desliza hasta la segunda y toca el centro, antes de que se asiente.
  await carousel.evaluate((element) => {
    const card = element.children[1] as HTMLElement;
    element.scrollTo({ left: card.offsetLeft - (element.clientWidth - card.offsetWidth) / 2, behavior: 'instant' });
    // A la altura de la propia tarjeta: sobre las que no han crecido queda el mapa.
    const { left, width } = element.getBoundingClientRect();
    const { top, height } = card.getBoundingClientRect();
    const target = document.elementFromPoint(left + width / 2, top + height / 2);
    target?.closest('button')?.click();
  });
  await expect(page.locator('#stop-title')).toHaveText(second.title);
  await expect(page.locator('[data-sheet]')).toBeVisible();
});
