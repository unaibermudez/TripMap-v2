import { test as base, expect, type Page, type Route } from '@playwright/test';
import { connectionRequest, connectionRequestId, connections } from '../src/fixtures/connectionsApi';

const CONSENT = `/conectar?solicitud=${connectionRequestId}`;
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

interface Options {
  mcp?: boolean;
  session?: boolean;
  request?: Partial<typeof connectionRequest>;
  connections?: typeof connections;
  /** Cómo responde cada `approve`, por orden; agotada la lista, 200. */
  approvals?: (200 | 403 | 404 | 'offline')[];
  missing?: boolean;
  /** Cuántas veces falla `providers` antes de responder. */
  providersDown?: number;
  redirectTo?: string;
}

async function mockApi(page: Page, options: Options = {}) {
  const server = {
    approvals: [] as { body: unknown; authorization: string | undefined; csrf: string | undefined }[],
    cancellations: 0,
    deleted: [] as string[],
  };
  let session = options.session ?? true;
  const list = [...(options.connections ?? [])];
  const pending = [...(options.approvals ?? [])];
  let providersDown = options.providersDown ?? 0;
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body) });
  const token = { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' };

  // El asistente: a donde vuelve el navegador.
  await page.route('https://claude.ai/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Asistente</h1>' }));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers' && providersDown > 0) {
      providersDown--;
      return json(route, 500, { status: 500 });
    }
    if (path === '/auth/providers') return json(route, 200, { google: false, registration: false, mcp: options.mcp ?? true });
    if (path === '/auth/refresh') return session ? json(route, 200, token) : route.fulfill({ status: 204 });
    if (path === '/auth/login') {
      session = true;
      return json(route, 200, token);
    }
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'], username: 'ana' });

    const connectionRequestPath = `/auth/connection-requests/${connectionRequestId}`;
    if (path === connectionRequestPath) {
      if (options.missing === true) return json(route, 404, { status: 404 });
      // Sin el token la API responde 401: si la web no lo manda, la pantalla no llega a salir.
      if (request.headers()['authorization'] !== 'Bearer tok') return json(route, 401, { status: 401 });
      return json(route, 200, { ...connectionRequest, ...options.request });
    }
    if (path === `${connectionRequestPath}/approve`) {
      server.approvals.push({
        body: request.postDataJSON() as unknown,
        authorization: request.headers()['authorization'],
        csrf: request.headers()['x-requested-with'],
      });
      const status = pending.shift() ?? 200;
      if (status === 'offline') return route.abort('internetdisconnected');
      if (status === 403) return json(route, 403, { status: 403, type: 'urn:tripmap:problem:connection-needs-session' });
      if (status === 404) return json(route, 404, { status: 404 });
      return json(route, 200, { redirectTo: options.redirectTo ?? `${CALLBACK}?code=abc` });
    }
    if (path === `${connectionRequestPath}/cancel`) {
      server.cancellations++;
      return json(route, 200, { redirectTo: `${CALLBACK}?error=access_denied` });
    }
    if (path === '/me/connections') return json(route, 200, list);
    if (path.startsWith('/me/connections/') && method === 'DELETE') {
      const id = path.slice('/me/connections/'.length);
      server.deleted.push(id);
      list.splice(list.findIndex((item) => item.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    if (path === '/public/trips') return json(route, 200, { items: [], page: 0, size: 100, totalItems: 0 });
    if (path === '/public/catalog') return json(route, 200, { journeys: [], templates: [] });
    return json(route, 404, { status: 404 });
  });
  return server;
}

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

const publish = (page: Page) => page.getByRole('checkbox', { name: 'Publicar y compartir' });
const remove = (page: Page) => page.getByRole('checkbox', { name: 'Borrar viajes' });
const connect = (page: Page) => page.getByRole('button', { name: 'Conectar', exact: true });

/** Cuánto se sale por un lado, en la página o en su zona de desplazamiento. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector('main')!.closest('.overflow-y-auto')!;
    return Math.max(scroller.scrollWidth - scroller.clientWidth, document.documentElement.scrollWidth - window.innerWidth);
  });

test('se aprueba con lo marcado, una sola vez, y vuelve al asistente', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto(CONSENT);

  await expect(page.getByRole('heading', { level: 1, name: 'Conectar un asistente' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('se presenta como «Claude»');
  await expect(page.getByRole('main')).toContainText('ana@example.com');
  await expect(page.getByText('Aprueba solo si lo acabas de pedir tú.')).toBeVisible();
  await expect(publish(page)).not.toBeChecked();
  await expect(remove(page)).not.toBeChecked();
  // Intro sin haber llegado a ningún botón no conecta nada.
  await page.keyboard.press('Enter');
  await publish(page).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  expect(server.approvals).toHaveLength(0);

  await connect(page).dblclick();

  await expect(page).toHaveURL(`${CALLBACK}?code=abc`);
  expect(server.approvals).toEqual([{ body: { publish: true, delete: false }, authorization: 'Bearer tok', csrf: 'tripmap' }]);
});

test('cancelar vuelve al asistente sin conectar', async ({ page }) => {
  const server = await mockApi(page);
  await page.goto(CONSENT);

  await page.getByRole('button', { name: 'Cancelar' }).click();

  await expect(page).toHaveURL(`${CALLBACK}?error=access_denied`);
  expect(server.cancellations).toBe(1);
  expect(server.approvals).toHaveLength(0);
});

test('sin sesión pasa por entrar y vuelve a la misma solicitud sin conectar solo', async ({ page }) => {
  const server = await mockApi(page, { session: false });
  await page.goto(CONSENT);
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(CONSENT)}`);

  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña').fill('una-contraseña-larga-1');
  await page.getByLabel('Contraseña').press('Enter');

  await expect(page).toHaveURL(CONSENT);
  await expect(connect(page)).toBeVisible();
  await expect(connect(page)).not.toBeFocused();
  expect(server.approvals).toHaveLength(0);
});

test('si la API pide sesión al aprobar, se vuelve a entrar y la solicitud sigue', async ({ page }) => {
  const server = await mockApi(page, { approvals: [403] });
  await page.goto(CONSENT);
  await connect(page).click();

  await expect(page.getByRole('alert')).toContainText('volver a entrar');
  await page.getByRole('button', { name: 'Volver a entrar' }).click();
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(CONSENT)}`);
  await page.getByLabel('Correo').fill('ana@example.com');
  await page.getByLabel('Contraseña').fill('una-contraseña-larga-1');
  await page.getByRole('button', { name: 'Entrar', exact: true }).last().click();

  await expect(page).toHaveURL(CONSENT);
  await connect(page).click();
  await expect(page).toHaveURL(`${CALLBACK}?code=abc`);
  expect(server.approvals).toHaveLength(2);
});

test('si falla el envío lo dice y conserva lo marcado', async ({ page }) => {
  await mockApi(page, { approvals: ['offline'] });
  await page.goto(CONSENT);
  await publish(page).check();
  await connect(page).click();

  await expect(page.getByRole('alert')).toHaveText('No se ha podido conectar. Comprueba tu conexión e inténtalo de nuevo.');
  await expect(publish(page)).toBeChecked();
  await connect(page).click();
  await expect(page).toHaveURL(`${CALLBACK}?code=abc`);
});

test('una solicitud caducada lo dice, al abrirla y al aprobarla', async ({ page }) => {
  await mockApi(page, { missing: true });
  await page.goto(CONSENT);
  await expect(page.getByRole('heading', { level: 1, name: 'Esta solicitud ha caducado' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Ir a Mis viajes' })).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, { approvals: [404] });
  await page.goto(CONSENT);
  await connect(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Esta solicitud ha caducado' })).toBeFocused();
});

test('avisa de un programa del ordenador y pinta el nombre como texto', async ({ page }) => {
  const name = '<img src=x onerror=alert(1)>';
  await mockApi(page, { request: { local: true, redirectHost: 'localhost', clientName: name } });
  await page.goto(CONSENT);

  await expect(page.getByRole('main')).toContainText('una app de tu ordenador (localhost)');
  await expect(page.getByRole('main')).toContainText('Es un programa de este ordenador.');
  await expect(page.getByRole('main')).toContainText(`se presenta como «${name}»`);
  await expect(page.locator('main img')).toHaveCount(0);
});

test('sin asistentes, Mi cuenta explica cómo conectar uno y copia la dirección', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockApi(page);
  await page.goto('/mi-cuenta');
  const card = page.getByRole('region', { name: 'Asistentes conectados' });
  await expect(card).toContainText('Todavía no tienes ninguno.');
  await expect(card.getByLabel('Dirección para tu asistente')).toHaveValue(`${baseURL}/mcp`);

  await card.getByRole('button', { name: 'Copiar dirección' }).click();

  await expect(card.getByRole('button', { name: 'Dirección copiada' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/mcp`);
});

test('desconectar pide confirmación y quita solo ese asistente', async ({ page }) => {
  const server = await mockApi(page, { connections });
  await page.goto('/mi-cuenta');
  const card = page.getByRole('region', { name: 'Asistentes conectados' });
  await expect(card.getByRole('listitem')).toHaveCount(2);

  await card.getByRole('button', { name: 'Desconectar Claude' }).click();
  const dialog = page.getByRole('alertdialog', { name: '¿Desconectar Claude?' });
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(server.deleted).toEqual([]);

  await card.getByRole('button', { name: 'Desconectar Claude' }).click();
  await dialog.getByRole('button', { name: 'Desconectar' }).click();

  await expect(card.getByRole('listitem')).toHaveCount(1);
  await expect(card.getByRole('heading', { name: 'Asistentes conectados' })).toBeFocused();
  expect(server.deleted).toEqual([connections[0]!.id]);
});

test('no sigue una dirección de vuelta que no sea segura', async ({ page }) => {
  await mockApi(page, { redirectTo: 'javascript:alert(1)' });
  await page.goto(CONSENT);
  await connect(page).click();

  await expect(page.getByRole('alert')).toContainText('No se ha podido conectar.');
  await expect(page).toHaveURL(CONSENT);
});

test('si no se sabe si está encendido, ofrece reintentar', async ({ page }) => {
  await mockApi(page, { providersDown: 1 });
  await page.goto(CONSENT);
  await expect(page.getByRole('heading', { level: 1, name: 'No se ha podido abrir la solicitud' })).toBeVisible();

  await page.getByRole('button', { name: 'Reintentar' }).click();

  await expect(connect(page)).toBeVisible();
});

test('apagado, las conexiones que ya hay se pueden desconectar, sin ofrecer otra', async ({ page }) => {
  const server = await mockApi(page, { mcp: false, connections });
  await page.goto('/mi-cuenta');
  const card = page.getByRole('region', { name: 'Asistentes conectados' });
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await expect(card).not.toContainText('/mcp');
  await expect(card).not.toContainText('conectar otro');

  for (const name of ['Claude', 'ChatGPT']) {
    await card.getByRole('button', { name: `Desconectar ${name}` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Desconectar' }).click();
    await expect(card.getByRole('button', { name: `Desconectar ${name}` })).toHaveCount(0);
  }

  await expect(card).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeFocused();
  expect(server.deleted).toHaveLength(2);
});

test('apagado, no hay ni pantalla ni sección', async ({ page }) => {
  await mockApi(page, { mcp: false });
  await page.goto(CONSENT);
  await expect(page.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeVisible();

  await page.goto('/mi-cuenta');
  await expect(page.getByRole('heading', { name: 'Borrar mi cuenta' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Asistentes conectados' })).toHaveCount(0);
});

for (const [name, path, ready] of [
  ['el consentimiento', CONSENT, 'Conectar un asistente'],
  ['la cuenta', '/mi-cuenta', 'Asistentes conectados'],
] as const) {
  test(`${name} no desborda a 360 px ni con la letra al 200 %`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await mockApi(page, { connections, request: { local: true, redirectHost: 'localhost' } });
    await page.goto(path);
    await expect(page.getByRole('heading', { name: ready })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}
