import { test as base, expect, type Page, type Route } from '@playwright/test';

interface User {
  id: string;
  email: string;
  emailVerified: boolean;
  roles: string[];
  username: string | null;
  displayName: string | null;
}

interface Options {
  signedIn?: boolean;
  username?: string | null;
  /** `/me` falla por el camino. */
  meFails?: boolean;
  publicTrips?: boolean;
  highlightsFail?: boolean;
}

const trip = (id: string, title: string, visibility: 'PUBLIC' | 'PRIVATE') => ({
  id, title, visibility, slug: title.toLowerCase(), idea: false, startDate: null, stopCount: 3, updatedAt: '2026-05-01T10:00:00Z', version: 1,
  trace: [[-21.9, 64.1], [-19, 63.4], [-15.2, 64.25]],
});

const PUBLIC_TRIPS = [trip('1', 'Islandia', 'PUBLIC'), trip('2', 'Japón', 'PUBLIC'), trip('3', 'Escocia', 'PUBLIC'), trip('4', 'Secreto', 'PRIVATE')];

/** Los usuarios que la API simulada rechaza, con su motivo. */
const UNAVAILABLE: Record<string, string> = { ocupado: 'username-taken', admin: 'username-reserved', otro: 'username-limit' };

async function mockApi(page: Page, options: Options = {}) {
  const server = {
    cookie: options.signedIn ?? true,
    user: {
      id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'],
      username: options.username === undefined ? 'ana' : options.username,
      displayName: options.username === null ? null : 'Ana',
    } as User,
    highlights: ['1'] as string[],
    profiles: [] as { username: string; displayName: string }[],
    duplicates: 0,
  };
  const token = { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body) });
  const invalid = (route: Route, status: number, type: string, pointer: string, code: string) =>
    json(route, status, { type: `urn:tripmap:problem:${type}`, status, errors: [{ pointer, code, message: 'texto del servidor' }] });

  /** Las reglas del nombre y del usuario, como en el servidor; `null` si valen. */
  const reject = (route: Route, profile: { username: string; displayName: string }) => {
    if (profile.displayName.trim() === '') return invalid(route, 400, 'invalid-request', '/displayName', 'visible-text');
    if (!/^[a-z0-9-]{3,20}$/.test(profile.username) && UNAVAILABLE[profile.username] === undefined) {
      return invalid(route, 400, 'invalid-request', '/username', 'pattern');
    }
    const reason = UNAVAILABLE[profile.username];
    return reason === undefined ? null : invalid(route, 409, reason, '/username', reason);
  };

  await page.route('**/services.arcgisonline.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: true, registration: true });
    if (path === '/auth/refresh') return server.cookie ? json(route, 200, token) : route.fulfill({ status: 204 });
    if (path === '/auth/login') {
      server.cookie = true;
      return json(route, 200, token);
    }
    if (path === '/auth/logout') {
      server.cookie = false;
      return route.fulfill({ status: 204 });
    }
    if (path === '/auth/register') {
      return reject(route, request.postDataJSON() as { username: string; displayName: string }) ?? route.fulfill({ status: 202 });
    }
    if (path === '/public/trips') return json(route, 200, { items: [], page: 0, size: 100, totalItems: 0 });
    if (path === '/public/catalog') return json(route, 200, { journeys: [], templates: [] });
    if (path === '/me') return options.meFails === true ? route.abort() : json(route, 200, server.user);
    if (path === '/me/profile' && method === 'PUT') {
      const profile = request.postDataJSON() as { username: string; displayName: string };
      server.profiles.push(profile);
      const rejected = reject(route, profile);
      if (rejected !== null) return rejected;
      server.user = { ...server.user, ...profile };
      return json(route, 200, server.user);
    }
    if (path === '/me/highlights') {
      if (method === 'GET') return json(route, 200, { tripIds: server.highlights });
      if (options.highlightsFail === true) return json(route, 500, { status: 500, title: 'Error' });
      server.highlights = (request.postDataJSON() as { tripIds: string[] }).tripIds;
      return json(route, 200, { tripIds: server.highlights });
    }
    if (path === '/trips') {
      const items = options.publicTrips === false ? [trip('4', 'Secreto', 'PRIVATE')] : PUBLIC_TRIPS;
      return json(route, 200, { items, page: 0, size: 100, totalItems: items.length });
    }
    return json(route, 404, { status: 404, title: 'Not Found' });
  });
  return server;
}

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // Los errores simulados de la API (y el `/me` cortado) los registra el navegador.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

async function shot(page: Page, name: string, project: string) {
  await page.setViewportSize(project === 'movil' ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.screenshot({ path: `e2e/screenshots/15.4/${name}-${project}.png`, fullPage: true });
}

const setup = (page: Page) => page.getByRole('heading', { level: 1, name: 'Elige cómo te verán' });
const nameField = (page: Page) => page.getByLabel('Nombre', { exact: true });
const userField = (page: Page) => page.getByLabel('Usuario', { exact: true });

async function choose(page: Page) {
  await nameField(page).fill('Ana Viajera');
  await userField(page).fill('ana-viaja');
  await page.getByRole('button', { name: 'Guardar y seguir' }).click();
}

test('el registro pone cada error en su campo y lleva el foco al primero', async ({ page }, info) => {
  await mockApi(page, { signedIn: false });
  await page.goto('/registro');
  await expect(userField(page)).toHaveAccessibleDescription('Letras minúsculas, números y guiones. Entre 3 y 20.');
  await expect(page.getByRole('link', { name: 'Entrar con Google' })).toBeVisible();
  await shot(page, 'registro', info.project.name);

  await nameField(page).fill('Ana');
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña').fill('contraseña-larga-1');
  const submit = page.getByRole('button', { name: 'Crear cuenta' });
  for (const [username, message] of [
    ['a!', /Usa de 3 a 20/],
    ['ocupado', /ya está cogido/],
    ['admin', /está reservado/],
    ['otro', /máximo de cambios/],
  ] as const) {
    await userField(page).fill(username);
    await submit.click();
    await expect(userField(page)).toHaveAccessibleDescription(message);
    await expect(userField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(userField(page)).toBeFocused();
  }
  await expect(page.getByText('texto del servidor')).toHaveCount(0);

  await nameField(page).fill(' ');
  await submit.click();
  await expect(nameField(page)).toHaveAccessibleDescription('Escribe un nombre con algún carácter visible.');
  await expect(nameField(page)).toBeFocused();
  await nameField(page).fill('Ana');
  await userField(page).fill('ocupado');
  await submit.click();
  await expect(userField(page)).toBeFocused();
  await shot(page, 'registro-errores', info.project.name);
});

test('tras entrar con contraseña pide el perfil y sigue a donde se iba', async ({ page }) => {
  const server = await mockApi(page, { signedIn: false, username: null });
  await page.goto('/login?next=%2Fmis-viajes%3Fvista%3Dtodas');
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña').fill('contraseña-larga-1');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(setup(page)).toBeVisible();
  // Nada se sugiere a partir del correo.
  await expect(nameField(page)).toHaveValue('');
  await expect(userField(page)).toHaveValue('');
  await choose(page);
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  await expect(page).toHaveURL(/\/mis-viajes\?vista=todas$/);
  expect(server.profiles).toEqual([{ username: 'ana-viaja', displayName: 'Ana Viajera' }]);
});

test('la vuelta de Google y la recarga también lo piden', async ({ page }, info) => {
  await mockApi(page, { username: null });
  await page.goto('/privacidad');
  await page.evaluate(() => sessionStorage.setItem('tripmap_next', '/mis-viajes'));
  await page.goto('/auth/callback');
  await expect(setup(page)).toBeVisible();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await page.reload();
  await expect(setup(page)).toBeVisible();
  await shot(page, 'primera-entrada', info.project.name);
  await choose(page);
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
});

test('la intención de copiar no se pierde ni crea la copia sola', async ({ page }) => {
  const server = await mockApi(page, { username: null });
  let duplicates = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/duplicate')) duplicates += 1;
  });
  await page.goto('/?copiar=dolomitas&desde=2027-06-12');
  await expect(setup(page)).toBeVisible();
  await choose(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(/\?copiar=dolomitas&desde=2027-06-12$/);
  expect(server.profiles).toHaveLength(1);
  expect(duplicates).toBe(0);
});

test('sin perfil se puede ver lo público, leer los textos legales y cerrar sesión', async ({ page }) => {
  await mockApi(page, { username: null });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Cuenta', exact: true })).toBeVisible();
  await expect(setup(page)).toHaveCount(0);

  await page.goto('/mis-viajes');
  await expect(setup(page)).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'política de privacidad' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeVisible();
  await page.goBack();
  await page.getByRole('main').getByRole('link', { name: 'condiciones de uso' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Condiciones de uso' })).toBeVisible();
  await page.goBack();

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
});

test('sin perfil se puede exportar o borrar la cuenta', async ({ page }) => {
  await mockApi(page, { username: null });
  await page.goto('/mi-cuenta');
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Descargar/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Borrar mi cuenta' })).toBeVisible();
  await expect(setup(page)).toHaveCount(0);
});

test('si /me no responde no se pide el usuario', async ({ page }) => {
  await mockApi(page, { username: null, meFails: true });
  await page.goto('/mis-viajes');
  await expect(page).toHaveURL(/\/login\?next=%2Fmis-viajes$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar' })).toBeVisible();
  await expect(setup(page)).toHaveCount(0);
});

test('editar perfil cambia el nombre, el usuario y hasta dos destacados', async ({ page }, info) => {
  const server = await mockApi(page);
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editar perfil' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Editar perfil' })).toBeVisible();
  await expect(nameField(page)).toHaveValue('Ana');
  await expect(userField(page)).toHaveValue('ana');
  await expect(page.getByRole('checkbox', { name: 'Secreto' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Islandia' })).toBeChecked();

  // Solo con el teclado.
  await page.getByRole('checkbox', { name: 'Japón' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('2 de 2 elegidos')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Escocia' })).toBeDisabled();
  await shot(page, 'editar-perfil', info.project.name);

  await userField(page).fill('ana-viaja');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cambios guardados.' })).toBeVisible();
  expect(server.profiles).toEqual([{ username: 'ana-viaja', displayName: 'Ana' }]);
  expect(server.highlights).toEqual(['1', '2']);
});

test('si fallan los destacados dice lo guardado y no pierde lo escrito', async ({ page }) => {
  await mockApi(page, { highlightsFail: true });
  await page.goto('/editar-perfil');
  await nameField(page).fill('Ana Nueva');
  await page.getByRole('checkbox', { name: 'Japón' }).check();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('alert')).toContainText('El nombre y el usuario se han guardado. Los destacados, no.');
  await expect(nameField(page)).toHaveValue('Ana Nueva');
  await expect(page.getByRole('checkbox', { name: 'Japón' })).toBeChecked();
});

test('si falla el usuario, los destacados se guardan y se dice', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto('/editar-perfil');
  await userField(page).fill('ocupado');
  await page.getByRole('checkbox', { name: 'Japón' }).check();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Los destacados se han guardado. El nombre y el usuario, no.');
  await expect(userField(page)).toHaveValue('ocupado');
  await expect(userField(page)).toHaveAccessibleDescription(/ya está cogido/);
  await expect(userField(page)).toBeFocused();
  expect(server.highlights).toEqual(['1', '2']);
});

test('sin viajes públicos lo explica', async ({ page }, info) => {
  await mockApi(page, { publicTrips: false });
  await page.goto('/editar-perfil');
  await expect(page.getByText(/Todavía no tienes viajes públicos/)).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await shot(page, 'editar-perfil-sin-publicos', info.project.name);
});

for (const [from, start] of [
  ['por su dirección', async (page: Page) => void (await page.goto('/mis-viajes?nuevo=1'))],
  [
    'desde la cabecera',
    async (page: Page) => {
      await page.goto('/privacidad');
      const link = page.getByRole('link', { name: 'Nuevo viaje' }).or(page.getByRole('menuitem', { name: 'Nuevo viaje' }));
      if (!(await link.isVisible())) await page.getByRole('button', { name: 'Cuenta' }).click();
      await link.click();
    },
  ],
] as const) {
  test(`«Nuevo viaje» ${from} sin usuario pide antes el perfil y después crea el viaje`, async ({ page }) => {
    await mockApi(page, { username: null });
    let created = 0;
    await page.route('**/api/v1/trips', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      created += 1;
      return route.fulfill({ status: 201, json: { id: 'nuevo' } });
    });
    await start(page);
    await expect(setup(page)).toBeVisible();
    expect(created).toBe(0);

    await choose(page);
    await expect(page).toHaveURL(/\/mis-viajes\/nuevo\/editar$/);
    expect(created).toBe(1);
  });
}
