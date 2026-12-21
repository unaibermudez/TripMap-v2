import { test as base, expect, type Page, type Route } from '@playwright/test';

const PASSWORD = 'contraseña-larga-1';
const NS = 'urn:tripmap:problem:';
const problem = (status: number, type: string, title: string) => JSON.stringify({ type: `${NS}${type}`, status, title });

interface MockOptions {
  /** La cookie de refresh ya está puesta. */
  signedIn?: boolean;
  verified?: boolean;
  /** `/me` responde 503: la API ha restablecido la contraseña, pero la web no puede cargar el usuario. */
  meDown?: boolean;
  /** El primer refresh espera a esta promesa y responde 401 borrando la cookie, como con una cookie revocada. */
  staleRefresh?: Promise<void>;
}

/** La API simulada del correo: el token bueno es `good`; verificar exige la cookie y la cabecera anti-CSRF. */
async function mockApi(page: Page, options: MockOptions = {}) {
  let cookie = options.signedIn ?? false;
  let verified = options.verified ?? false;
  const calls = { refresh: 0, verify: 0, resend: 0, reset: [] as string[], refreshBeforeVerify: false, me: [] as string[], order: [] as string[] };
  const token = { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' };
  // Restablecer abre una sesión nueva: un token distinto del que da el login o el refresh.
  const resetToken = { accessToken: 'tok-reset', expiresIn: 900, tokenType: 'Bearer' };
  const json = (route: Route, status: number, body: string, type = 'application/problem+json') =>
    route.fulfill({ status, contentType: type, body });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const authorization = request.headers()['authorization'];
    const authorized = authorization === 'Bearer tok' || authorization === 'Bearer tok-reset';

    if (path === '/auth/providers') return json(route, 200, JSON.stringify({ google: false }), 'application/json');
    if (path === '/auth/refresh') {
      calls.refresh += 1;
      if (options.staleRefresh !== undefined && calls.refresh === 1) {
        calls.order.push('refresh pedido');
        await options.staleRefresh;
        cookie = false;
        calls.order.push('refresh 401');
        return json(route, 401, problem(401, 'invalid-refresh-token', 'Sesión no válida'));
      }
      return cookie ? json(route, 200, JSON.stringify(token), 'application/json') : route.fulfill({ status: 204 });
    }
    if (path === '/auth/login') {
      const body = request.postDataJSON() as { password: string };
      if (body.password !== PASSWORD) return json(route, 401, problem(401, 'bad-credentials', 'Credenciales no válidas'));
      cookie = true;
      return json(route, 200, JSON.stringify(token), 'application/json');
    }
    if (path === '/auth/logout') {
      cookie = false;
      return route.fulfill({ status: 204 });
    }
    if (path === '/auth/verify-email') {
      calls.verify += 1;
      calls.refreshBeforeVerify = calls.refresh > 0;
      expect(request.headers()['x-requested-with']).toBe('tripmap');
      const { token: sent } = request.postDataJSON() as { token: string };
      if (sent !== 'good') return json(route, 400, problem(400, 'invalid-email-token', 'Enlace no válido'));
      if (!cookie) return json(route, 403, problem(403, 'verification-needs-session', 'Hace falta la sesión'));
      verified = true;
      return route.fulfill({ status: 204 });
    }
    if (path === '/auth/password-reset') {
      const { email } = request.postDataJSON() as { email: string };
      calls.reset.push(email);
      return email === 'limite@example.com' ? json(route, 429, problem(429, 'too-many-requests', 'Demasiadas peticiones')) : route.fulfill({ status: 202 });
    }
    if (path === '/auth/password-reset/confirm') {
      const body = request.postDataJSON() as { token: string; password: string };
      if (body.token !== 'good') return json(route, 400, problem(400, 'invalid-email-token', 'Enlace no válido'));
      calls.order.push('confirm');
      cookie = true;
      verified = true;
      return json(route, 200, JSON.stringify(resetToken), 'application/json');
    }
    if (!authorized) return json(route, 401, JSON.stringify({ status: 401, title: 'Unauthorized' }));
    if (path === '/me') {
      calls.me.push(authorization ?? '');
      if (options.meDown) return json(route, 503, JSON.stringify({ status: 503, title: 'Service Unavailable' }));
      return json(route, 200, JSON.stringify({ id: 'u1', email: 'ana@example.com', emailVerified: verified, emailVerificationRequired: true, roles: ['USER'] }), 'application/json');
    }
    if (path === '/me/verify-email') {
      calls.resend += 1;
      return calls.resend > 3 ? json(route, 429, problem(429, 'too-many-requests', 'Demasiadas peticiones')) : route.fulfill({ status: 202 });
    }
    if (path === '/trips') return json(route, 200, JSON.stringify({ items: [], page: 0, size: 100, totalItems: 0 }), 'application/json');
    return json(route, 404, JSON.stringify({ status: 404, title: 'Not Found' }));
  });
  return { calls };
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

const pending = (page: Page) => page.evaluate(() => sessionStorage.length);

test('«¿Olvidaste la contraseña?» lleva a pedir el enlace y la confirmación es neutra', async ({ page }) => {
  const { calls } = await mockApi(page);
  await page.goto('/login');
  await page.getByRole('link', { name: '¿Olvidaste la contraseña?' }).click();
  await expect(page).toHaveURL(/\/recuperar-contrasena$/);
  // Sin esperar al cambio de página, el campo de /login (aún montado) recibiría el texto.
  await expect(page.getByRole('heading', { name: 'Recuperar la contraseña' })).toBeVisible();
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Si hay una cuenta con ese correo');
  expect(calls.reset).toEqual(['ana@example.com']);
});

test('enviar el formulario vacío no llama a la API y pide el email', async ({ page }) => {
  const { calls } = await mockApi(page);
  await page.goto('/recuperar-contrasena');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByLabel('Correo')).toHaveAccessibleDescription('Escribe el correo de tu cuenta.');
  expect(calls.reset).toEqual([]);
});

test('pedir demasiados enlaces avisa y bloquea el botón', async ({ page }) => {
  await mockApi(page);
  await page.goto('/recuperar-contrasena');
  await page.getByLabel('Correo').fill('limite@example.com');
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByRole('alert')).toHaveText('Has pedido demasiados enlaces. Espera un rato y vuelve a intentarlo.');
  await expect(page.getByRole('button', { name: 'Enviar enlace' })).toBeDisabled();
});

test('restablecer: el token sale de la URL, una contraseña corta se corrige y la buena entra en Mis viajes', async ({ page }) => {
  await mockApi(page);
  await page.goto('/restablecer?token=good');
  await expect(page.getByRole('heading', { name: 'Nueva contraseña' })).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);
  await page.getByLabel(/Contraseña nueva/).fill('corta');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page.getByLabel(/Contraseña nueva/)).toHaveAccessibleDescription('La contraseña tiene que tener al menos 10 caracteres.');
  await page.getByLabel(/Contraseña nueva/).fill('una-contraseña-nueva');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toHaveCount(0);
});

test('restablecer con una sesión abierta entra con la sesión nueva', async ({ page }) => {
  const { calls } = await mockApi(page, { signedIn: true });
  await page.goto('/restablecer?token=good');
  await page.getByLabel(/Contraseña nueva/).fill('una-contraseña-nueva');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await expect.poll(() => calls.me.at(-1)).toBe('Bearer tok-reset');
});

test('restablecer con el refresh del arranque pendiente espera a que acabe y conserva la sesión nueva', async ({ page }) => {
  let release: () => void = () => undefined;
  const { calls } = await mockApi(page, { staleRefresh: new Promise((resolve) => (release = resolve)) });
  await page.goto('/restablecer?token=good');
  await page.getByLabel(/Contraseña nueva/).fill('una-contraseña-nueva');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page.getByRole('button', { name: 'Guardar y entrar' })).toBeDisabled();
  release();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  expect(calls.order).toEqual(['refresh pedido', 'refresh 401', 'confirm']);
  // La cookie que queda es la nueva: al recargar se sigue dentro.
  await page.reload();
  await expect.poll(() => calls.me.length).toBeGreaterThan(1);
  await expect(page).toHaveURL(/\/mis-viajes$/);
});

test('si la contraseña cambia pero no se puede cargar la cuenta, ofrece entrar sin rebotar', async ({ page }) => {
  await mockApi(page, { meDown: true });
  await page.goto('/restablecer?token=good');
  await page.getByLabel(/Contraseña nueva/).fill('una-contraseña-nueva');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Contraseña cambiada' })).toBeVisible();
  await page.getByRole('link', { name: 'Entrar', exact: true }).last().click();
  await expect(page).toHaveURL(/\/login$/);
});

test('restablecer con un enlace caducado ofrece pedir otro', async ({ page }) => {
  await mockApi(page);
  await page.goto('/restablecer?token=mal');
  await page.getByLabel(/Contraseña nueva/).fill('una-contraseña-nueva');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Este enlace ya no vale' })).toBeVisible();
  await page.getByRole('link', { name: 'Pedir un enlace nuevo' }).click();
  await expect(page).toHaveURL(/\/recuperar-contrasena$/);
});

test('verificar con sesión: renueva la sesión antes, confirma y no deja el token en la URL ni guardado', async ({ page }) => {
  const { calls } = await mockApi(page, { signedIn: true });
  await page.goto('/verificar-email?token=good');
  await expect(page.getByRole('heading', { name: 'Correo verificado' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('ana@example.com está confirmado');
  await expect(page).not.toHaveURL(/token=/);
  expect(calls.refreshBeforeVerify).toBe(true);
  expect(calls.verify).toBe(1);
  expect(await pending(page)).toBe(0);
});

test('verificar sin sesión: entra y se reintenta solo con el mismo token', async ({ page }) => {
  const { calls } = await mockApi(page);
  await page.goto('/verificar-email?token=good');
  await expect(page.getByRole('heading', { name: 'Entra para confirmar tu correo' })).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);
  expect(await pending(page)).toBe(1);

  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fverificar-email$|\/login\?next=\/verificar-email$/);
  await expect(page.getByText('Al entrar lo confirmamos con el mismo enlace.')).toBeVisible();
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Correo verificado' })).toBeVisible();
  expect(calls.verify).toBe(2);
  expect(await pending(page)).toBe(0);
});

test('un enlace caducado, con sesión, permite reenviar el correo', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/verificar-email?token=mal');
  await expect(page.getByRole('heading', { name: 'Este enlace ya no vale' })).toBeVisible();
  await page.getByRole('button', { name: 'Reenviar el enlace' }).click();
  await expect(page.getByRole('status')).toContainText('Te hemos enviado otro correo');
});

test('un enlace caducado sin sesión pide entrar', async ({ page }) => {
  await mockApi(page);
  await page.goto('/verificar-email?token=mal');
  await expect(page.getByText('Entra en tu cuenta para pedir otro correo de confirmación.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Entrar', exact: true }).last()).toHaveAttribute('href', '/login?next=/verificar-email');
});

test('la franja de «Mis viajes» avisa a la cuenta sin verificar y permite reenviar el correo', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  await page.goto('/mis-viajes');
  const strip = page.getByText('Confirma tu correo para publicar y subir fotos.');
  await expect(strip).toBeVisible();
  await page.getByRole('button', { name: 'Reenviar el enlace' }).click();
  await expect(page.getByText('Te hemos enviado otro correo. Revisa también el correo no deseado.')).toBeVisible();
});

test('la franja no sale con el email verificado', async ({ page }) => {
  await mockApi(page, { signedIn: true, verified: true });
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
  await expect(page.getByText('Confirma tu correo para publicar y subir fotos.')).toHaveCount(0);
});
