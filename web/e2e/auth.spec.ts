import { test as base, expect, type Page, type Route } from '@playwright/test';

interface MockOptions {
  google?: boolean;
  /** La cookie de refresh ya está puesta (se vuelve de Google o se recarga con sesión). */
  signedIn?: boolean;
  registration?: 'open' | 'closed' | 'invalid';
  createTrip?: { status: number; body: unknown };
}

interface Trip {
  id: string;
  idea: boolean;
  slug: string;
  startDate: string | null;
  stopCount: number;
  title: string;
  updatedAt: string;
  version: number;
  visibility: 'PRIVATE' | 'LINK' | 'PUBLIC';
}

const PASSWORD = 'contraseña-larga-1';
const problem = (status: number, title: string, detail?: string, errors?: unknown) =>
  JSON.stringify({ status, title, ...(detail === undefined ? {} : { detail }), ...(errors === undefined ? {} : { errors }) });

/** La API simulada de la sesión: la cookie de refresh es un booleano en el lado del servidor. */
async function mockApi(page: Page, options: MockOptions = {}) {
  let cookie = options.signedIn ?? false;
  let nextId = 2;
  const trips: Trip[] = [
    { id: '1', idea: false, slug: 'islandia', startDate: '2026-04-12', stopCount: 7, title: 'Islandia', updatedAt: '2026-05-01T10:00:00Z', version: 1, visibility: 'PUBLIC' },
  ];
  const calls = { refresh: 0, login: 0 };
  const token = { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' };
  const json = (route: Route, status: number, body: string, type = 'application/problem+json') =>
    route.fulfill({ status, contentType: type, body });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    const authorized = request.headers()['authorization'] === 'Bearer tok';

    if (path === '/auth/providers') return json(route, 200, JSON.stringify({ google: options.google ?? false, registration: options.registration !== 'closed' }), 'application/json');
    if (path === '/auth/refresh') {
      calls.refresh += 1;
      expect(request.headers()['x-requested-with']).toBe('tripmap');
      // Sin cookie no hay sesión: 204, como el servidor.
      return cookie ? json(route, 200, JSON.stringify(token), 'application/json') : route.fulfill({ status: 204 });
    }
    if (path === '/auth/login') {
      calls.login += 1;
      const body = request.postDataJSON() as { password: string };
      if (body.password !== PASSWORD) return json(route, 401, problem(401, 'Credenciales no válidas'));
      cookie = true;
      return json(route, 200, JSON.stringify(token), 'application/json');
    }
    if (path === '/auth/logout') {
      expect(request.headers()['x-requested-with']).toBe('tripmap');
      cookie = false;
      return route.fulfill({ status: 204 });
    }
    if (path === '/auth/register') {
      if (options.registration === 'closed') return json(route, 403, problem(403, 'Registro cerrado', 'El registro está cerrado por ahora.'));
      if (options.registration === 'invalid') {
        return json(route, 400, problem(400, 'Petición no válida', undefined, [{ pointer: '/email', code: 'email', message: 'El correo no es válido' }]));
      }
      return route.fulfill({ status: 202 });
    }
    if (!authorized) return json(route, 401, problem(401, 'Unauthorized'));
    if (path === '/me') {
      return json(route, 200, JSON.stringify({ id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] }), 'application/json');
    }
    if (path === '/trips' && method === 'GET') {
      return json(route, 200, JSON.stringify({ items: trips, page: 0, size: 100, totalItems: trips.length }), 'application/json');
    }
    if (path === '/trips' && method === 'POST') {
      if (options.createTrip !== undefined) return json(route, options.createTrip.status, JSON.stringify(options.createTrip.body));
      const body = request.postDataJSON() as Pick<Trip, 'title' | 'visibility'>;
      const created = { ...body, idea: false, id: String(nextId), slug: `viaje-${nextId}`, startDate: null, stopCount: 0, updatedAt: '2026-06-01T10:00:00Z', version: 0 };
      trips.push(created);
      nextId += 1;
      return json(route, 201, JSON.stringify(created), 'application/json');
    }
    const match = /^\/trips\/(.+)$/.exec(path);
    if (match !== null && method === 'DELETE') {
      trips.splice(trips.findIndex((t) => t.id === match[1]), 1);
      return route.fulfill({ status: 204 });
    }
    return json(route, 404, problem(404, 'Not Found'));
  });
  return { calls, trips };
}

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // Los 401 y 4xx simulados de la API los registra el navegador como error: son esperados.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

async function fillLogin(page: Page, password = PASSWORD) {
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

test('un login correcto lleva a Mis viajes con la lista', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await fillLogin(page);
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Islandia' });
  await expect(row.getByText('Viaje', { exact: true })).toHaveCount(0);
  await expect(row).toContainText('Público');
  await expect(row).toContainText('7 paradas');
  // Toda la fila lleva al editor; el visor público está en el menú de la fila.
  await expect(row.getByRole('link', { name: 'Islandia', exact: true })).toHaveAttribute('href', '/mis-viajes/1/editar');
  await row.getByRole('button', { name: 'Más acciones de Islandia' }).click();
  await expect(page.getByRole('menuitem', { name: 'Ver público' })).toHaveAttribute('href', '/t/islandia');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Cuenta' })).toContainText('Salir');
});

test('un login fallido muestra un error genérico y se queda en la página', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await fillLogin(page, 'mala');
  await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos.');
  await expect(page).toHaveURL(/\/login$/);
});

test('el registro entra directamente con las mismas credenciales', async ({ page }) => {
  await mockApi(page);
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Usuario').fill('ana-viaja');
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel(/Contraseña/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/mis-viajes$/);
});

test('si tras el registro no se puede entrar, avisa de que la cuenta está creada', async ({ page }) => {
  await mockApi(page);
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Usuario').fill('ana-viaja');
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel(/Contraseña/).fill('otra-contraseña-1');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('status')).toContainText('Cuenta creada, ya puedes entrar');
});

test('con el registro cerrado, /registro lo dice sin pedir datos y lleva al catálogo', async ({ page }) => {
  await mockApi(page, { registration: 'closed' });
  await page.goto('/registro');
  await expect(page.getByText('Ahora mismo no se pueden crear cuentas.')).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Ver viajes' })).toHaveAttribute('href', '/#catalogo');
});

test('con el registro cerrado, el login no ofrece crear cuenta ni promete que Google la crea', async ({ page }) => {
  await mockApi(page, { google: true, registration: 'closed' });
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'Continuar con Google' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Crear una' })).toHaveCount(0);
  await expect(page.getByText(/se crea una cuenta/)).toHaveCount(0);
});

test('si no se puede saber si el registro está abierto, se da por cerrado y se puede entrar', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/providers', (route) => route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }));
  await page.goto('/registro');
  await expect(page.getByText('Ahora mismo no se pueden crear cuentas.')).toBeVisible();
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'Crear una' })).toHaveCount(0);
  await fillLogin(page);
  await expect(page).toHaveURL(/\/mis-viajes$/);
});

test('al salir se olvida a dónde volver tras Google', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.evaluate(() => sessionStorage.setItem('tripmap_next', '/condiciones'));
  await page.getByRole('menuitem', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('tripmap_next'))).toBeNull();
});

test('la vuelta de Google lleva a donde se estaba, y solo dentro de la aplicación', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/privacidad');
  await page.evaluate(() => sessionStorage.setItem('tripmap_next', '/condiciones'));
  await page.goto('/auth/callback');
  await expect(page).toHaveURL(/\/condiciones$/);

  await page.evaluate(() => sessionStorage.setItem('tripmap_next', '//evil.example'));
  await page.goto('/auth/callback');
  await expect(page).toHaveURL(/localhost:\d+\/mis-viajes$/);
});

test('un error de validación se pinta en su campo', async ({ page }) => {
  await mockApi(page, { registration: 'invalid' });
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Usuario').fill('ana-viaja');
  await page.getByLabel('Correo').fill('ana');
  await page.getByLabel(/Contraseña/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByLabel('Correo')).toHaveAccessibleDescription('El correo no es válido');
  await expect(page.getByLabel('Correo')).toHaveAttribute('aria-invalid', 'true');
});

test('el botón de Google solo aparece si el proveedor está activo', async ({ page }) => {
  await mockApi(page, { google: true });
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'Continuar con Google' })).toHaveAttribute('href', '/oauth2/authorization/google');

  await page.unrouteAll();
  await mockApi(page, { google: false });
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continuar con Google' })).toHaveCount(0);
});

test('/login muestra el mensaje de los códigos de error de Google', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login?error=registration-closed');
  await expect(page.getByRole('alert')).toHaveText('El registro está cerrado por ahora.');
});

test('recargar la página mantiene la sesión vía refresh', async ({ page }) => {
  const { calls } = await mockApi(page);
  await page.goto('/login');
  await fillLogin(page);
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Islandia' })).toBeVisible();
  expect(calls.refresh).toBeGreaterThanOrEqual(2);
});

test('el token no se guarda en el almacenamiento del navegador', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await fillLogin(page);
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain('tok');
});

test('salir cierra la sesión y Mis viajes pide entrar con retorno', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Salir' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  await page.goto('/mis-viajes');
  await expect(page).toHaveURL(/\/login\?next=%2Fmis-viajes$/);
  await fillLogin(page);
  await expect(page).toHaveURL(/\/mis-viajes$/);
});

test('salir desde la portada también cierra la sesión', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Salir' }).click();
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
});

test('la vuelta de Google recupera la sesión y, si falla, vuelve al login con el error', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/auth/callback');
  await expect(page).toHaveURL(/\/mis-viajes$/);

  await page.unrouteAll();
  await mockApi(page, { signedIn: false });
  await page.goto('/auth/callback');
  await expect(page).toHaveURL(/\/login\?error=oauth-failed$/);
  await expect(page.getByRole('alert')).toContainText('No se ha podido entrar con Google');
});

test('crear y borrar un viaje', async ({ page }) => {
  const { trips } = await mockApi(page, { signedIn: true });
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Nuevo viaje' }).click();
  // Crear lleva al editor del viaje nuevo.
  await expect(page).toHaveURL(/\/mis-viajes\/2\/editar$/);
  // Como si se hubiera escrito en él: sin tocar nada no saldría en la lista.
  const created = trips[1];
  if (created === undefined) throw new Error('no se ha creado el viaje');
  Object.assign(created, { title: 'Japón', visibility: 'LINK', version: 1 });
  await page.goto('/mis-viajes');
  const row = page.getByRole('listitem').filter({ hasText: 'Japón' });
  await expect(row).toContainText('Con enlace');
  // Sin publicar, el menú no ofrece el visor público.
  await row.getByRole('button', { name: 'Más acciones de Japón' }).click();
  await expect(page.getByRole('menuitem', { name: 'Ver público' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Borrar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(row).toHaveCount(0);
  // El título sigue en la página, en el aviso de que ha ido a la papelera.
  await expect(page.getByRole('status').filter({ hasText: 'papelera' })).toContainText('«Japón», en la papelera');
});

test('la cuota superada se muestra con el texto del servidor', async ({ page }) => {
  await mockApi(page, {
    signedIn: true,
    createTrip: { status: 409, body: { status: 409, title: 'Cuota superada', detail: 'Has alcanzado el máximo de 20 viajes.' } },
  });
  await page.goto('/mis-viajes');
  await page.getByRole('button', { name: 'Nuevo viaje' }).click();
  await expect(page.getByRole('alert')).toHaveText('Has alcanzado el máximo de 20 viajes.');
  await expect(page).toHaveURL(/\/mis-viajes$/);

  // Desde la cabecera se explica bajo ella, sin cambiar de página.
  // En móvil el enlace está en el menú de la cuenta.
  const link = page.getByRole('link', { name: 'Nuevo viaje' });
  if (await link.isVisible()) await link.click();
  else {
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Nuevo viaje' }).click();
  }
  await expect(page.getByRole('alert')).toContainText('Has alcanzado el máximo de 20 viajes.');
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
