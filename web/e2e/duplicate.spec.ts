import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** La idea de viaje del catálogo: la ruta de Islandia sin fecha de inicio. */
const template = structuredClone(islandiaTripView);
template.id = 'tpl-1';
template.slug = 'dolomitas-5-dias';
template.title = 'Dolomitas en 5 días';
template.idea = true;
template.startDate = null;

const PUBLIC_TRIPS = {
  items: [{ id: 'tpl-1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', description: null, idea: true, startDate: null, days: 11, stops: 30, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, authorUsername: null, authorDisplayName: null, point: [-19, 63.4] }],
  page: 0,
  size: 100,
  totalItems: 1,
};

const NEW_TRIP = {
  id: 'new-1', slug: 'mi-viaje-a-las-dolomitas', title: 'Mi viaje a las Dolomitas', description: null, idea: false, visibility: 'PRIVATE', startDate: '2027-06-12',
  featured: false, version: 0, createdAt: '2026-12-15T10:00:00Z', updatedAt: '2026-12-15T10:00:00Z', canEdit: true,
};

const itinerary = { version: 0, startDate: '2027-06-12', chapters: template.itinerary.chapters };

interface Server {
  registration: boolean;
  posts: { id: string; body: { title: string; startDate: string } }[];
  reply: 'created' | 'quota';
}

async function mockApi(page: Page, signedIn: boolean): Promise<Server> {
  const server: Server = { registration: false, posts: [], reply: 'created' };
  await page.route('**/services.arcgisonline.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const json = (status: number, body: unknown, contentType = 'application/json') => route.fulfill({ status, contentType, body: JSON.stringify(body) });
    if (path === '/public/trips') return json(200, PUBLIC_TRIPS);
    if (path === '/public/trips/dolomitas-5-dias') return json(200, template);
    if (path === '/public/trips/dolomitas-5-dias/geometry') return json(200, islandiaTripGeometry, 'application/geo+json');
    if (path === '/auth/providers') return json(200, { google: false, registration: server.registration });
    if (path === '/auth/refresh') {
      return signedIn ? json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }) : json(401, { status: 401, title: 'Unauthorized' }, 'application/problem+json');
    }
    if (path === '/me') return json(200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/new-1') return json(200, NEW_TRIP);
    if (path === '/trips/new-1/itinerary') return json(200, itinerary);
    if (path === '/trips/new-1/geometry') return json(200, islandiaTripGeometry, 'application/geo+json');
    if (path === '/auth/login') return json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/trips' && request.method() === 'GET') return json(200, { items: [], page: 0, size: 20, totalItems: 0 });
    if (path === '/trips/tpl-1/duplicate' && request.method() === 'POST') {
      server.posts.push({ id: 'tpl-1', body: request.postDataJSON() as { title: string; startDate: string } });
      if (server.reply === 'quota') {
        return json(409, { type: 'urn:tripmap:problem:quota-exceeded', title: 'Cuota superada', status: 409, detail: 'Has llegado al límite de tu cuenta (20).' }, 'application/problem+json');
      }
      return route.fulfill({ status: 201, contentType: 'application/json', headers: { ETag: '"0"' }, body: JSON.stringify(NEW_TRIP) });
    }
    return json(404, { status: 404, title: 'Not Found' }, 'application/problem+json');
  });
  return server;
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

const options = (page: Page) => page.getByRole('button', { name: 'Más opciones', exact: true });
const action = (page: Page) => page.getByRole('menuitem', { name: 'Copiar y editar' });

async function copy(page: Page): Promise<void> {
  await options(page).click();
  await action(page).click();
}
const mine = (page: Page) => page.getByRole('dialog', { name: 'Tu copia de Dolomitas en 5 días' });
const guest = (page: Page) => page.getByRole('dialog', { name: 'Dolomitas en 5 días, con tus fechas' });
const date = (page: Page) => page.getByLabel('¿Qué día empiezas?');

/** Es una píldora: sus esquinas quedan fuera del área que se toca. */
async function expectUncovered(button: Locator): Promise<void> {
  await expect(button).toBeInViewport({ ratio: 1 });
  const covered = await button.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const corners = [left + 14, right - 14].flatMap((x) => [top + 14, bottom - 14].map((y) => [x, y] as const));
    return corners.some(([x, y]) => !element.contains(document.elementFromPoint(x, y)));
  });
  expect(covered).toBe(false);
}

test.describe('copiar y editar una idea de viaje', () => {
  test('desde el catálogo: elige la fecha, ve las fechas de cada capítulo, crea la copia y la abre', async ({ page }) => {
    const server = await mockApi(page, true);
    await page.goto('/#catalogo');
    await copy(page);

    const dialog = mine(page);
    await expect(dialog.getByLabel('Nombre')).toHaveValue('Dolomitas en 5 días');
    await expect(dialog.getByText('Las 30 paradas, con sus textos y fotos. Solo la ves tú.')).toBeVisible();
    await expect(dialog.getByText('Las fotos y el relato', { exact: false })).toHaveCount(0);
    await expect(dialog.getByText('Elige el día 1 y verás las fechas de cada capítulo.')).toBeVisible();

    // Sin fecha no se envía.
    await dialog.getByRole('button', { name: 'Crear mi copia' }).click();
    await expect(dialog.getByText('Elige el día en que empieza.')).toBeVisible();
    expect(server.posts).toHaveLength(0);

    await date(page).fill('2027-06-12');
    await expect(dialog.getByText('12–14 jun 2027')).toBeVisible();

    await dialog.getByLabel('Nombre').fill('Mi viaje a las Dolomitas');
    await dialog.getByRole('button', { name: 'Crear mi copia' }).click();
    await expect(page).toHaveURL(/\/mis-viajes\/new-1\/ver$/);
    await expect(page.getByText('Copia creada. La tienes en Mis viajes.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: 'Editar' })).toBeVisible();
    await expect(page.getByText('Tu copia', { exact: true })).toBeVisible();
    expect(server.posts).toEqual([{ id: 'tpl-1', body: { title: 'Mi viaje a las Dolomitas', startDate: '2027-06-12' } }]);
  });

  test('sin sesión y con el registro cerrado: no va al login, ve sus fechas y guarda el enlace', async ({ page }) => {
    const server = await mockApi(page, false);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: (data: { url: string }) => Promise.resolve(void (document.title = data.url)) });
    });
    await page.goto('/#catalogo');
    await copy(page);

    const dialog = guest(page);
    await expect(dialog.getByText('Ahora mismo no se pueden crear cuentas.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Crear cuenta' })).toHaveCount(0);
    await date(page).fill('2027-06-12');
    await expect(dialog.getByText('12–14 jun 2027')).toBeVisible();
    await dialog.getByRole('button', { name: 'Guardar el enlace' }).click();
    await expect.poll(() => page.title()).toMatch(/\/t\/dolomitas-5-dias\?copiar=dolomitas-5-dias&desde=2027-06-12$/);
    await expect(page).toHaveURL(/\/#catalogo$/);
    expect(server.posts).toHaveLength(0);
  });

  test('sin «compartir» del sistema, el enlace se copia', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mockApi(page, false);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
    await page.goto('/#catalogo');
    await copy(page);
    await guest(page).getByRole('button', { name: 'Guardar el enlace' }).click();
    await expect(guest(page).getByText('Enlace copiado.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/t/dolomitas-5-dias?copiar=dolomitas-5-dias');
  });

  test('tras entrar con contraseña se reabre con la fecha puesta y sin crear nada', async ({ page }) => {
    const server = await mockApi(page, false);
    await page.goto('/?tipo=itinerarios');
    await copy(page);
    await date(page).fill('2027-06-12');
    await guest(page).getByRole('button', { name: 'Ya tengo cuenta: entrar' }).click();
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel('Correo').fill('ana@example.com');
    await page.getByLabel('Contraseña').fill('contraseña-larga-1');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();

    await expect(mine(page)).toBeVisible();
    await expect(date(page)).toHaveValue('2027-06-12');
    expect(server.posts).toHaveLength(0);
    // Al cerrar, la URL se queda como estaba.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/\?tipo=itinerarios$/);
  });

  test('al cambiar de disposición con el diálogo abierto se conservan el nombre y la fecha', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await mockApi(page, true);
    await page.goto('/#catalogo');
    await copy(page);
    await mine(page).getByLabel('Nombre').fill('Mi viaje a las Dolomitas');
    await date(page).fill('2027-06-12');

    for (const width of [600, 1024]) {
      await page.setViewportSize({ width, height: 768 });
      // El grupo «Vista» solo existe en escritorio: la disposición ya ha cambiado.
      await expect(page.getByRole('group', { name: 'Vista', includeHidden: true })).toHaveCount(width < 768 ? 0 : 1);
      await expect(mine(page).getByLabel('Nombre')).toHaveValue('Mi viaje a las Dolomitas');
      await expect(date(page)).toHaveValue('2027-06-12');
    }
  });

  test('mientras se abre la copia no se puede crear otra ni cerrar, y «Atrás» no reabre la hoja', async ({ page }) => {
    const server = await mockApi(page, true);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/trips/new-1', async (route) => {
      await gate;
      await route.fulfill({ json: NEW_TRIP });
    });
    await page.goto('/privacidad');
    await page.goto('/?copiar=dolomitas-5-dias&desde=2027-06-12');
    const create = mine(page).getByRole('button', { name: 'Crear mi copia' });
    const loading = page.waitForRequest('**/api/v1/trips/new-1');
    await create.click();
    await loading;

    // Red lenta: el diálogo sigue ahí mientras carga la copia. `force`, porque el botón está desactivado.
    await create.click({ force: true });
    await page.keyboard.press('Escape');
    await expect(create).toBeDisabled();
    release();

    await expect(page).toHaveURL(/\/mis-viajes\/new-1\/ver$/);
    expect(server.posts).toHaveLength(1);
    await expect(page.getByText('Copia creada.', { exact: false })).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(page).toHaveURL(/localhost:\d+\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Viajes parada a parada, sobre el mapa');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('con el registro cerrado, a 320×568 el aviso se ve entero sin desplazar', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await mockApi(page, false);
    await page.goto('/?copiar=dolomitas-5-dias&desde=2027-06-12');
    const notice = guest(page).getByText('Ahora mismo no se pueden crear cuentas.').locator('..');
    await expect(notice).toBeInViewport({ ratio: 1 });
  });

  for (const width of [320, 360, 390]) {
    test(`a ${width} px el diálogo no se desplaza en horizontal`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 });
      await mockApi(page, true);
      await page.goto('/?copiar=dolomitas-5-dias&desde=2027-06-12');
      await expect(date(page)).toBeVisible();
      const loose = await mine(page).evaluate((dialog) =>
        [dialog, ...dialog.querySelectorAll('*')]
          .filter((element) => element.scrollWidth > element.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(element).overflowX))
          .map((element) => element.className),
      );
      expect(loose).toEqual([]);
      // Un campo que no respeta su hueco, como la fecha de Safari en iOS, tampoco lo desplaza.
      const scroller = date(page).locator('xpath=ancestor::*[contains(@class, "overflow-y-auto")]');
      await expect(scroller).toHaveCSS('overflow-x', 'hidden');
    });
  }

  test('tras volver de Google se reabre con la fecha puesta', async ({ page }) => {
    const server = await mockApi(page, true);
    await page.goto('/privacidad');
    await page.evaluate(() => sessionStorage.setItem('tripmap_next', '/?copiar=dolomitas-5-dias&desde=2027-06-12'));
    await page.goto('/auth/callback');
    await expect(mine(page)).toBeVisible();
    await expect(date(page)).toHaveValue('2027-06-12');
    expect(server.posts).toHaveLength(0);
  });

  test('con el registro abierto ofrece crear cuenta, y el registro vuelve a la idea', async ({ page }) => {
    const server = await mockApi(page, false);
    server.registration = true;
    await page.goto('/#catalogo');
    await copy(page);
    await date(page).fill('2027-06-12');
    await expect(guest(page).getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toBeVisible();
    await expect(guest(page).getByText('Ahora mismo no se pueden crear cuentas.')).toHaveCount(0);
    await guest(page).getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL(/\/registro\?next=%2F%3Fcopiar%3Ddolomitas-5-dias%26desde%3D2027-06-12$/);
  });

  test('un error del servidor, como la cuota, se ve en el diálogo y no cierra nada', async ({ page }) => {
    const server = await mockApi(page, true);
    server.reply = 'quota';
    await page.goto('/#catalogo');
    await copy(page);
    await date(page).fill('2027-06-12');
    await mine(page).getByRole('button', { name: 'Crear mi copia' }).click();
    await expect(mine(page).getByRole('alert')).toContainText('Has llegado al límite de tu cuenta (20).');
    await expect(page).toHaveURL(/\/#catalogo$/);
  });

  test('en el visor de la idea hay un «Copiar y editar» que abre el mismo diálogo', async ({ page, isMobile }) => {
    test.skip(isMobile, 'El visor se prueba en escritorio.');
    await mockApi(page, true);
    await page.goto('/t/dolomitas-5-dias');
    await expect(page.getByText(/^Idea de viaje · /)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Creada por TripMap con IA. No es el viaje de una persona.')).toBeVisible();
    await expect(page.getByText('Te quedas una copia con tus fechas, para cambiar lo que quieras.')).toBeVisible();
    await copy(page);
    await expect(date(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  // Los controles del mapa y la antigua tarjeta tapaban el botón con un título largo.
  for (const width of [360, 390, 768, 1140, 1280]) {
    test(`a ${width} px nada tapa «Copiar y editar» en el visor`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'El ancho lo pone la prueba.');
      await page.setViewportSize({ width, height: 800 });
      await mockApi(page, true);
      await page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) =>
        route.fulfill({ json: { ...template, title: 'Oeste de Estados Unidos en 15 días' } }),
      );
      await page.goto('/t/dolomitas-5-dias?stop=thingvellir');
      // En móvil está en la hoja del viaje.
      if (width < 768) await page.getByRole('button', { name: 'Viaje', exact: true }).click();
      const button = options(page);
      await expect(button).toBeVisible({ timeout: 30_000 });
      await expectUncovered(button);
      await button.click();
      await expectUncovered(action(page));
      await action(page).click();
      await expect(page.getByRole('dialog', { name: /^Tu copia de/ })).toBeVisible();
    });
  }

  for (const width of [768, 1140, 1280]) {
    test(`a ${width} px nada tapa «Copiar y editar» en la vista general del panel`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'El panel es de escritorio.');
      await page.setViewportSize({ width, height: 800 });
      await mockApi(page, true);
      await page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) =>
        route.fulfill({ json: { ...template, title: 'Oeste de Estados Unidos en 15 días' } }),
      );
      await page.goto('/t/dolomitas-5-dias');
      const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
      await expect(panel.getByRole('heading', { name: 'Oeste de Estados Unidos en 15 días' })).toBeVisible({ timeout: 30_000 });
      await expectUncovered(options(page));
      await options(page).click();
      await expectUncovered(action(page));
      await action(page).click();
      await expect(page.getByRole('dialog', { name: /^Tu copia de/ })).toBeVisible();
    });
  }

  test('en la cabecera de una parada, «Copiar y editar» está en su menú y abre el diálogo', async ({ page, isMobile }) => {
    test.skip(isMobile, 'La cabecera con «Paradas» es del panel.');
    await mockApi(page, true);
    await page.goto('/t/dolomitas-5-dias?stop=thingvellir');
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await panel.getByRole('button', { name: 'Más opciones' }).click({ timeout: 30_000 });
    await expectUncovered(action(page));
    await action(page).click();
    await expect(page.getByRole('dialog', { name: /^Tu copia de/ })).toBeVisible();
  });

  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [667, 375]] as const) {
    test(`en móvil a ${width}×${height} «Copiar y editar» cabe en la hoja del viaje y abre el diálogo`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'La hoja del viaje es de móvil.');
      await page.setViewportSize({ width, height });
      await mockApi(page, true);
      await page.goto('/t/dolomitas-5-dias');
      await expect(options(page)).toBeInViewport({ ratio: 1, timeout: 30_000 });
      const start = page.getByRole('button', { name: 'Empezar el viaje' }).locator('span');
      expect(await start.evaluate((span) => span.scrollWidth - span.clientWidth)).toBe(0);
      await options(page).click();
      await expectUncovered(action(page));
      expect((await action(page).boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');
      await expect(action(page)).toBeHidden();
      await expect(options(page)).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(action(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(date(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(options(page)).toBeFocused();
    });
  }

  const ofPerson = { ...template, idea: false, startDate: '2026-04-29', authorUsername: 'ana', authorDisplayName: 'Ana Pérez' };
  const NOTE = 'Te llevas la ruta y las 30 paradas con sus días. Las fotos y el relato son de Ana Pérez y se quedan en su viaje.';
  const asPerson = (page: Page) => page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) => route.fulfill({ json: ofPerson }));

  test('el viaje de una persona también se copia, y dice que las fotos y el relato se quedan en el original', async ({ page, isMobile }) => {
    const server = await mockApi(page, true);
    await asPerson(page);
    await page.goto('/t/dolomitas-5-dias');
    await expect(options(page)).toBeInViewport({ ratio: 1, timeout: 30_000 });
    await expect(page.getByText('Ana Pérez')).toBeVisible();
    await expect(page.getByText('Idea de viaje', { exact: false })).toHaveCount(0);
    await expect(page.getByText('Creada por TripMap con IA', { exact: false })).toHaveCount(0);
    if (!isMobile) {
      await expect(page.getByText('Las fotos y el relato se quedan en el original.')).toBeVisible();
    }
    await copy(page);
    await expect(mine(page).getByText(`${NOTE} Solo la ves tú.`)).toBeVisible();
    await page.screenshot({ path: `e2e/screenshots/15.6/copiar-${isMobile ? 390 : 1440}.png` });
    await date(page).fill('2027-06-12');
    await mine(page).getByRole('button', { name: 'Crear mi copia' }).click();
    await expect(page).toHaveURL(/\/mis-viajes\/new-1\/ver$/);
    expect(server.posts).toEqual([{ id: 'tpl-1', body: { title: 'Dolomitas en 5 días', startDate: '2027-06-12' } }]);
  });

  test('sin sesión, la copia pendiente del viaje de una persona se reabre con su frase', async ({ page }) => {
    await mockApi(page, false);
    await asPerson(page);
    await page.goto('/?copiar=dolomitas-5-dias&desde=2027-06-12');
    await expect(guest(page).getByText(NOTE)).toBeVisible();
    await expect(date(page)).toHaveValue('2027-06-12');
  });
});
