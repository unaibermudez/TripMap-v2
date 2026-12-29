import { test as base, expect, type Page } from '@playwright/test';

/** La API simulada mínima de la cabecera: con o sin sesión, un usuario normal o administrador. */
async function mockApi(page: Page, options: { signedIn?: boolean; roles?: string[]; registration?: boolean } = {}): Promise<void> {
  const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill(json(200, { google: false, registration: options.registration ?? true }));
    if (path === '/auth/refresh') {
      return options.signedIn === true ? route.fulfill(json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' })) : route.fulfill({ status: 204 });
    }
    if (path === '/me') {
      return route.fulfill(json(200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: options.roles ?? ['USER'] }));
    }
    if (path === '/trips') return route.fulfill(json(200, { items: [], page: 0, size: 100, totalItems: 0 }));
    if (path === '/public/trips') return route.fulfill(json(200, { items: [], page: 0, size: 100, totalItems: 0 }));
    if (path === '/public/catalog') return route.fulfill(json(200, { journeys: [], templates: [] }));
    return route.fulfill(json(404, { status: 404, title: 'Not Found' }));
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

const account = (page: Page) => page.getByRole('button', { name: 'Cuenta', exact: true });

/** Ni la página ni la cabecera se salen del ancho de la ventana, y la cabecera mide 56 px. */
async function expectHeaderFits(page: Page): Promise<void> {
  const header = page.getByRole('banner');
  // Tras navegar, la página puede montar su cabecera una vez más al resolverse la sesión: se mide con reintentos.
  await expect.poll(async () => (await header.boundingBox())?.height).toBe(56);
  const overflow = await page.evaluate(() => {
    const el = document.querySelector('header');
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      header: (el?.scrollWidth ?? 0) - (el?.clientWidth ?? 0),
    };
  });
  expect(overflow).toEqual({ page: 0, header: 0 });
}

test.describe('cabecera en escritorio', () => {
  test.skip(({ isMobile }) => isMobile, 'La cabecera de móvil tiene sus propias pruebas.');

  test('con el registro cerrado no se ofrece crear cuenta', async ({ page }) => {
    await mockApi(page, { registration: false });
    const providers = page.waitForResponse('**/api/v1/auth/providers');
    await page.goto('/privacidad');
    await providers;
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Crear cuenta' })).toHaveCount(0);
  });

  test('anónimo: Explorar, Entrar y Crear cuenta', async ({ page }) => {
    await mockApi(page);
    await page.goto('/privacidad');
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await expect(nav.getByRole('link', { name: 'Explorar' })).toHaveAttribute('href', '/#catalogo');
    await expect(nav.getByRole('link', { name: 'Mis viajes' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
    await page.getByRole('link', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL('/registro');
    await expectHeaderFits(page);
  });

  test('con sesión: Mis viajes marcado, Nuevo viaje abre el alta y Explorar lleva a la portada', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/mis-viajes');
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await expect(nav.getByRole('link', { name: 'Mis viajes' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Explorar' })).not.toHaveAttribute('aria-current', 'page');

    await page.getByRole('link', { name: 'Nuevo viaje' }).click();
    await expect(page.getByRole('dialog', { name: 'Nuevo viaje' })).toBeVisible();
    await expect(page).toHaveURL(/\/mis-viajes$/);
    // El diálogo es modal: se cierra antes de usar la navegación.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await nav.getByRole('link', { name: 'Explorar' }).click();
    await expect(page).toHaveURL('/#catalogo');
    // La portada tiene su propia cabecera, con «Mis viajes» y la cuenta.
    await expect(page.getByRole('banner').getByRole('link', { name: 'Mis viajes' })).toBeVisible();
    await expect(account(page)).toBeVisible();
  });

  test('el menú de cuenta se abre, se recorre con el teclado y Escape lo cierra devolviendo el foco', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/mis-viajes');
    const button = account(page);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toHaveText('A');

    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu', { name: 'Cuenta' });
    await expect(page.getByText('Sesión iniciada como')).toBeVisible();
    await expect(page.getByText('ana@example.com')).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText(['Mis viajes', 'Editar perfil', 'Mi cuenta', 'Salir']);
    await expect(menu.getByRole('menuitem', { name: 'Mis viajes' })).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Editar perfil' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem', { name: 'Salir' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Mis viajes' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem', { name: 'Salir' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  test('el menú se cierra al hacer clic fuera y al navegar, y solo un administrador ve Administración', async ({ page }) => {
    await mockApi(page, { signedIn: true, roles: ['ADMIN'] });
    await page.goto('/mis-viajes');
    await account(page).click();
    await expect(page.getByRole('menuitem', { name: 'Administración' })).toBeVisible();

    await page.getByRole('heading', { name: 'Mis viajes' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);

    await account(page).click();
    await page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
    await expect(page).toHaveURL('/mi-cuenta');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('con la sesión sin resolver la cabecera reserva el hueco y no salta', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockApi(page, { signedIn: true });
    await page.route('**/api/v1/auth/refresh', async (route) => {
      await gate;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }) });
    });
    await page.goto('/privacidad');
    const logo = page.getByRole('link', { name: 'TripMap' });
    const explore = page.getByRole('link', { name: 'Explorar' });
    await expect(logo).toBeVisible();
    await expect(account(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entrar' })).toHaveCount(0);
    // Con las fuentes ya cargadas: el cambio de la tipografía de respaldo a la web también mueve las cajas.
    await page.evaluate(() => document.fonts.ready);
    const before = [await logo.boundingBox(), await explore.boundingBox()];
    release();
    await expect(account(page)).toBeVisible();
    expect([await logo.boundingBox(), await explore.boundingBox()]).toEqual(before);
  });
});

for (const width of [360, 390]) {
  test.describe(`cabecera a ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('anónimo: Entrar y un menú con Explorar y Crear cuenta, sin desbordar', async ({ page }) => {
      await mockApi(page);
      await page.goto('/privacidad');
      await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Crear cuenta' })).toHaveCount(0);
      await expect(page.getByRole('navigation', { name: 'Principal' })).toBeHidden();
      await expectHeaderFits(page);

      await page.getByRole('button', { name: 'Menú' }).click();
      await expect(page.getByRole('menuitem')).toHaveText(['Explorar', 'Crear cuenta']);
      await expect(page.getByRole('menuitem', { name: 'Explorar' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Menú' })).toBeFocused();
    });

    test('con sesión: solo el avatar, y su menú trae Explorar y Nuevo viaje', async ({ page }) => {
      await mockApi(page, { signedIn: true, roles: ['ADMIN'] });
      await page.goto('/mis-viajes');
      await expect(account(page)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Nuevo viaje' })).toHaveCount(0);
      await expectHeaderFits(page);

      await account(page).click();
      await expect(page.getByRole('menuitem')).toHaveText(['Explorar', 'Nuevo viaje', 'Mis viajes', 'Editar perfil', 'Mi cuenta', 'Administración', 'Salir']);
      await expect(page.getByRole('menuitem', { name: 'Explorar' })).toBeFocused();
      const box = await page.getByRole('menu').boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true);
    });
  });
}
