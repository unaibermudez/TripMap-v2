import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** El visor en móvil: el buscador, los días, la hoja del viaje y las ventanas bajas. */
const oneDay = structuredClone(islandiaTripView);
oneDay.slug = 'un-dia';
for (const chapter of oneDay.itinerary.chapters) {
  for (const stop of chapter.stops) {
    stop.dayStart = 1;
    stop.dayEnd = null;
  }
}

async function mockApi(page: Page, signedIn = false): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') {
      return signedIn
        ? route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } })
        : route.fulfill({ status: 204 });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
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
  await expect(searchButton(page)).toBeVisible();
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
  await expect(page.getByRole('menuitem')).toHaveText(['Mis viajes', 'Mi cuenta', 'Salir']);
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

test('con un solo día no hay fila de días', async ({ page }) => {
  await mockApi(page);
  await page.goto('/t/un-dia?stop=thingvellir');
  await expect(page.getByRole('button', { name: /^Buscar en / })).toBeVisible();
  await expect(days(page)).toHaveCount(0);
});

test('la búsqueda filtra sin tildes y elegir lleva a la parada con su tarjeta', async ({ page }) => {
  await open(page);
  const before = await historyLength(page);
  await searchButton(page).click();
  const field = search(page).getByRole('searchbox', { name: 'Buscar una parada' });
  await expect(field).toBeFocused();
  // Modal: lo de detrás queda inerte.
  await page.getByRole('button', { name: 'Vista general' }).evaluate((button) => (button as HTMLElement).focus());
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
  await expect(sheet(page)).toContainText('11 días · 30 paradas · en coche');
  await expect(sheet(page)).toContainText('29 abr – 9 may 2026 · 6 capítulos');

  await grabber('Ampliar').click();
  expect(await height()).toBeGreaterThan(half + 100);
  await grabber('Reducir').click();
  await expect.poll(height).toBeCloseTo(half, 0);

  // Arrastrando hacia abajo se queda en la cabecera.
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

const roundButtons = (page: Page) => [
  page.getByRole('button', { name: 'Centrar en la parada actual' }),
  page.getByRole('button', { name: 'Vista general' }),
  page.getByRole('button', { name: /^Cambiar a / }),
];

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
      await expect(page.getByRole('button', { name: 'Vista general' })).toBeHidden();
      await expect(page.getByRole('button', { name: /^(Ampliar|Reducir) el relato$/ })).toHaveCount(0);
    } else {
      for (const button of roundButtons(page)) await expectReachable(button);
    }
    await panel.getByRole('button', { name: 'Cerrar el relato' }).click();

    await page.getByRole('button', { name: 'Vista general' }).click();
    await expectTripSheetOpen(page, page.getByRole('button', { name: 'Seguir en Þingvellir' }));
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
