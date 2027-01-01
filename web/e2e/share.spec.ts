import { test as base, expect, type Page, type Route } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

const ITINERARY = {
  chapters: [
    {
      id: 'c1',
      title: 'Llegada',
      subtitle: null,
      color: '#c2410c',
      stops: [
        { id: 's1', slug: 'reikiavik', name: 'Reikiavik', title: 'Reikiavik', country: 'IS', coords: [-21.94, 64.15], dayStart: 1, dayEnd: null, body: '', arrivalMode: null, arrivalVia: [], photos: [] },
      ],
    },
  ],
};

const TOKEN = 'k3Zp0wQ8vN1mXa5RtYb7LcD2eFgH4jUiOsWx9VnBqMo';

interface Link {
  id: string;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

interface Server {
  version: number;
  visibility: string;
  links: Link[];
  patches: { ifMatch: string | undefined; body: Record<string, unknown> }[];
  creations: string[];
  /** Publicar responde 403 `email-not-verified` (la exigencia de 4.2 está activa y la cuenta sin verificar). */
  unverified: boolean;
  resends: number;
  /** Lo ha retirado un administrador: publicar responde 403 `trip-withdrawn`. */
  withdrawnAt: string | null;
  /** El viaje no tiene ninguna parada. */
  empty: boolean;
  /** Las peticiones que responden 500. */
  fails: { create?: boolean; patch?: boolean; revoke?: boolean; list?: boolean; read?: boolean };
  /** Leer el viaje se queda sin respuesta. */
  silentRead: boolean;
  /** El PATCH se corta sin respuesta, habiendo entrado o no. */
  cut: 'entered' | 'lost' | null;
  /** Mientras no se resuelva, la lista de enlaces no responde. */
  holdList: Promise<void> | null;
  /** Mientras no se resuelva, crear un enlace no responde. */
  hold: Promise<void> | null;
}

function trip(server: Server) {
  return {
    id: 't1',
    slug: 'islandia-corta',
    title: 'Islandia corta',
    description: null,
    idea: false,
    visibility: server.visibility,
    startDate: null,
    featured: false,
    version: server.version,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    canEdit: true,
    withdrawnAt: server.withdrawnAt,
  };
}

async function mockApi(page: Page): Promise<Server> {
  const server: Server = {
    version: 1,
    visibility: 'PRIVATE',
    links: [{ id: 'old', status: 'EXPIRED', createdAt: '2026-12-01T10:00:00Z', expiresAt: '2026-12-08T10:00:00Z', revokedAt: null }],
    patches: [],
    creations: [],
    unverified: false,
    resends: 0,
    withdrawnAt: null,
    empty: false,
    fails: {},
    silentRead: false,
    hold: null,
    cut: null,
    holdList: null,
  };
  const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body), headers });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
    if (path === '/trips/t1' && method === 'GET' && server.silentRead) return;
    if (path === '/trips/t1' && method === 'GET' && server.fails.read === true) return route.abort();
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, trip(server), { ETag: `"${server.version}"` });
    if (path === '/me/verify-email') {
      server.resends += 1;
      return route.fulfill({ status: 202 });
    }
    if (path === '/trips/t1' && method === 'PATCH' && server.unverified) {
      return json(route, 403, { type: 'urn:tripmap:problem:email-not-verified', status: 403, title: 'Correo sin verificar' });
    }
    if (path === '/trips/t1' && method === 'PATCH' && server.fails.patch === true) return json(route, 500, { status: 500, title: 'Error' });
    if (path === '/trips/t1' && method === 'PATCH') {
      const body = request.postDataJSON() as { visibility?: string };
      server.patches.push({ ifMatch: request.headers()['if-match'], body });
      if (server.cut === 'lost') return route.abort();
      if (request.headers()['if-match'] !== `"${server.version}"`) return json(route, 412, { status: 412, title: 'Versión antigua' });
      if (server.withdrawnAt !== null && body.visibility !== 'PRIVATE') {
        return json(route, 403, { type: 'urn:tripmap:problem:trip-withdrawn', status: 403, title: 'Viaje retirado' });
      }
      if (body.visibility !== undefined) server.visibility = body.visibility;
      server.version += 1;
      if (server.cut === 'entered') return route.abort();
      return json(route, 200, trip(server), { ETag: `"${server.version}"` });
    }
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, server.empty ? { chapters: [] } : ITINERARY, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/share-links' && method === 'GET') {
      await server.holdList;
      return server.fails.list === true ? json(route, 500, { status: 500, title: 'Error' }) : json(route, 200, server.links);
    }
    if (path === '/trips/t1/share-links' && method === 'POST') {
      const { expiry } = request.postDataJSON() as { expiry: string };
      server.creations.push(expiry);
      await server.hold;
      if (server.fails.create === true) return json(route, 500, { status: 500, title: 'Error' });
      const link: Link = { id: `l${server.links.length}`, status: 'ACTIVE', createdAt: '2026-12-15T10:00:00Z', expiresAt: expiry === 'NEVER' ? null : '2099-01-01T00:00:00Z', revokedAt: null };
      server.links.unshift(link);
      return json(route, 201, { link, token: TOKEN });
    }
    const revoke = /^\/trips\/t1\/share-links\/(.+)$/.exec(path);
    if (revoke !== null && method === 'DELETE') {
      if (server.fails.revoke === true) return json(route, 500, { status: 500, title: 'Error' });
      const link = server.links.find((item) => item.id === revoke[1]);
      if (link !== undefined) link.status = 'REVOKED';
      return route.fulfill({ status: 204 });
    }
    // Lo que abre quien recibe el enlace.
    if (path === `/public/shared/${TOKEN}`) return json(route, 200, { ...islandiaTripView, visibility: 'LINK' });
    if (path === `/public/shared/${TOKEN}/geometry`) return json(route, 200, islandiaTripGeometry);
    return json(route, 404, { status: 404, title: 'Not Found' });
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

/** Lo que hace la API al retirar: privado, con fecha y una versión más. */
function withdraw(server: Server): void {
  server.withdrawnAt = '2026-12-20T10:00:00Z';
  server.visibility = 'PRIVATE';
  server.version += 1;
}

const WITHDRAWN = 'Un administrador ha retirado este viaje y no se puede publicar. Puedes seguir editándolo.';
const PRIVATE_SENTENCE = 'Quien tenga el enlace podrá ver el viaje. No saldrá en el catálogo.';

async function openDialog(page: Page) {
  await page.goto('/mis-viajes/t1/editar');
  await page.getByRole('button', { name: /^Compartir/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const clipboardText = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

test.describe('compartir un viaje', () => {
  test.skip(({ isMobile }) => isMobile, 'El flujo del editor se prueba en escritorio.');

  test('la visibilidad se cambia en el diálogo, con If-Match, y el botón la refleja', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const open = page.getByRole('button', { name: /^Compartir/ });
    await expect(open).toContainText('Privado');

    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await expect(dialog.getByText('Mientras el viaje sea privado, ningún enlace abre.')).toBeVisible();

    // Controlado: se marca cuando el servidor confirma, no al hacer clic.
    await dialog.getByRole('radio', { name: /Por enlace/ }).click();
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeChecked();
    expect(server.patches).toEqual([{ ifMatch: '"1"', body: { visibility: 'LINK' } }]);
    await expect(dialog.getByText('Mientras el viaje sea privado')).toBeHidden();

    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await expect(dialog).toBeHidden();
    await expect(open).toContainText('Con enlace');
    // El formulario del viaje ya no tiene la visibilidad: se cambia solo aquí.
    await expect(page.getByLabel('Visibilidad')).toHaveCount(0);
  });

  test('publicar con el email sin verificar enseña el aviso y deja reenviar el correo', async ({ page }) => {
    const server = await mockApi(page);
    server.unverified = true;
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^Compartir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('radio', { name: /Público/ }).click();

    await expect(dialog.getByRole('alert')).toContainText('Verifica tu correo para publicar');
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await dialog.getByRole('button', { name: 'Reenviar el enlace' }).click();
    await expect(dialog.getByRole('status')).toContainText('Te hemos enviado otro correo');
    expect(server.resends).toBe(1);
  });

  test('un viaje retirado dice por qué antes de intentarlo y solo deja «Privado» y revocar', async ({ page }) => {
    const server = await mockApi(page);
    server.withdrawnAt = '2026-12-20T10:00:00Z';
    server.links[0]!.status = 'ACTIVE';
    const dialog = await openDialog(page);
    await expect(dialog.getByText(WITHDRAWN)).toBeVisible();
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click({ force: true });
    await dialog.getByRole('button', { name: 'Opciones' }).click();

    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeDisabled();
    await expect(dialog.getByRole('radio', { name: /Público/ })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toBeDisabled();
    await expect(dialog.getByText('Al crear uno')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /^Revocar/ })).toBeEnabled();
    expect(server.creations).toEqual([]);
    expect(server.patches).toEqual([]);
  });

  test('si lo retiran con el diálogo abierto, publicar dice por qué y sigue privado', async ({ page }) => {
    const server = await mockApi(page);
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toBeEnabled();
    withdraw(server);
    await dialog.getByRole('radio', { name: /Público/ }).click();

    // El servidor contesta 412, no 403: la versión es lo primero que mira.
    await expect(dialog.getByText(WITHDRAWN)).toBeVisible();
    expect(server.patches).toEqual([{ ifMatch: '"1"', body: { visibility: 'PUBLIC' } }]);
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await expect(page.getByRole('button', { name: /^Compartir/, includeHidden: true })).toContainText('Privado');
    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
  });

  for (const visibility of ['LINK', 'PUBLIC']) {
    test(`retirado con el editor abierto (${visibility}), «Copiar enlace» no copia nada y dice por qué`, async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const server = await mockApi(page);
      server.visibility = visibility;
      await page.goto('/mis-viajes/t1/editar');
      await expect(page.getByRole('button', { name: /^Compartir/ })).toBeVisible();
      await page.evaluate(() => navigator.clipboard.writeText('lo de antes'));
      withdraw(server);
      // Antes de que conteste la relectura tampoco se puede copiar.
      await page.getByRole('button', { name: /^Compartir/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
      await dialog.getByRole('button', { name: 'Copiar enlace' }).click({ force: true });

      await expect(dialog.getByText(WITHDRAWN)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
      expect(await clipboardText(page)).toBe('lo de antes');
      expect(server.creations).toEqual([]);
    });
  }

  test('si no se puede releer el viaje al abrir, el diálogo sigue funcionando', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    server.visibility = 'PUBLIC';
    await page.goto('/mis-viajes/t1/editar');
    await expect(page.getByRole('button', { name: /^Compartir/ })).toBeVisible();
    server.fails.read = true;
    await page.getByRole('button', { name: /^Compartir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(await clipboardText(page)).toContain('/islandia-corta');
  });

  test('si releer el viaje se queda sin respuesta, los botones vuelven pasado el plazo', async ({ page }) => {
    // El plazo real son 15 s; aquí, uno. El reloj simulado de Playwright no mueve `AbortSignal.timeout`.
    await page.addInitScript(() => {
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = (ms) => timeout(ms / 15);
    });
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await expect(page.getByRole('button', { name: /^Compartir/ })).toBeVisible();
    server.silentRead = true;
    await page.getByRole('button', { name: /^Compartir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
  });

  test('crea un enlace, enseña la dirección una sola vez y lo revoca', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^Compartir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await expect(dialog.getByText('Caducado')).toBeVisible();

    await dialog.getByLabel('Caduca').selectOption('DAYS_30');
    await dialog.getByRole('button', { name: 'Crear enlace' }).click();
    const address = dialog.getByLabel('Dirección del enlace');
    await expect(address).toHaveValue(new RegExp(`/s/${TOKEN}$`));
    await expect(dialog.getByText('Por seguridad no se vuelve a mostrar.')).toBeVisible();
    expect(server.creations).toEqual(['DAYS_30']);
    // El viaje era privado: antes de crear el enlace ha pasado a «Por enlace».
    expect(server.patches.map((patch) => patch.body)).toEqual([{ visibility: 'LINK' }]);
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeChecked();
    await expect(dialog.getByText('Activo')).toBeVisible();

    // Cerrar y volver a abrir: la lista sigue, la dirección no.
    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await page.getByRole('button', { name: /^Compartir/ }).click();
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await expect(dialog.getByText('Activo')).toBeVisible();
    await expect(dialog.getByLabel('Dirección del enlace')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Revocar' }).click();
    await expect(dialog.getByText('Revocado: ya no abre')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Revocar' })).toHaveCount(0);
  });

  test('Esc cierra el diálogo y el foco vuelve al botón', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const open = page.getByRole('button', { name: /^Compartir/ });
    await open.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('la X cierra el diálogo, el foco inicial está dentro y vuelve al botón', async ({ page }) => {
    await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    const open = page.getByRole('button', { name: /^Compartir/ });
    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription(PRIVATE_SENTENCE);
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('copiar el enlace de un viaje privado: antes no cambia nada y lo copiado abre el viaje', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    const dialog = await openDialog(page);
    await expect(dialog.getByText(PRIVATE_SENTENCE)).toBeVisible();
    // Lo demás está plegado.
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toHaveCount(0);
    expect(server.patches).toEqual([]);
    expect(server.creations).toEqual([]);

    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(server.patches.map((patch) => patch.body)).toEqual([{ visibility: 'LINK' }]);
    expect(server.creations).toEqual(['NEVER']);
    const copied = await clipboardText(page);
    expect(copied).toBe(`${new URL(page.url()).origin}/s/${TOKEN}`);

    await page.goto(copied);
    await expect(page.getByRole('heading', { name: islandiaTripView.title })).toBeVisible({ timeout: 30_000 });
  });

  test('si no se puede crear el enlace, el viaje sigue privado y no se copia nada', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    server.fails.create = true;
    const dialog = await openDialog(page);
    await page.evaluate(() => navigator.clipboard.writeText('antes'));
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
    expect(server.patches).toEqual([]);
    expect(server.visibility).toBe('PRIVATE');
    expect(await clipboardText(page)).toBe('antes');
  });

  test('si no se puede pasar a «Por enlace», se revoca el enlace recién creado y no se copia nada', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    server.fails.patch = true;
    const dialog = await openDialog(page);
    await page.evaluate(() => navigator.clipboard.writeText('antes'));
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByText('No se ha podido compartir el viaje.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
    expect(server.visibility).toBe('PRIVATE');
    expect(server.links.map((link) => link.status)).toEqual(['REVOKED', 'EXPIRED']);
    expect(await clipboardText(page)).toBe('antes');

    // Lo mismo desde «Crear enlace»; si tampoco se puede revocar, queda en la lista.
    server.fails.revoke = true;
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('button', { name: 'Crear enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Revocar' })).toBeVisible();
    await expect(dialog.getByText('No se ha podido compartir el viaje.')).toHaveCount(2);
    await expect(dialog.getByLabel('Dirección del enlace')).toHaveCount(0);
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
  });

  test('con enlaces activos de antes, avisa de que volverán a funcionar', async ({ page }) => {
    const server = await mockApi(page);
    server.links.push({ id: 'vivo', status: 'ACTIVE', createdAt: '2026-12-02T10:00:00Z', expiresAt: null, revokedAt: null });
    const dialog = await openDialog(page);
    await expect(dialog.getByText('También volverán a funcionar los enlaces que ya creaste.')).toBeVisible();
    expect(server.patches).toEqual([]);
  });

  test('si el cambio entra y la respuesta se pierde, se relee y enseña la visibilidad real', async ({ page }) => {
    const server = await mockApi(page);
    server.cut = 'entered';
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('radio', { name: /Por enlace/ }).click();
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeChecked();
    await expect(dialog.getByRole('alert')).toHaveCount(0);

    // La versión es la nueva: el siguiente cambio no choca.
    server.cut = null;
    await dialog.getByRole('radio', { name: /Privado/ }).click();
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    expect(server.patches.map((patch) => patch.ifMatch)).toEqual(['"1"', '"2"']);
    expect(server.visibility).toBe('PRIVATE');
  });

  test('si el cambio no entra, sigue la opción de antes y lo dice', async ({ page }) => {
    const server = await mockApi(page);
    server.cut = 'lost';
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('radio', { name: /Por enlace/ }).click();
    await expect(dialog.getByRole('alert')).toContainText('No se ha podido conectar');
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    expect(server.visibility).toBe('PRIVATE');
  });

  test('sin poder releer dice que no se sabe y deja volver a «Privado»', async ({ page }) => {
    const server = await mockApi(page);
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    server.cut = 'entered';
    server.fails.read = true;
    await dialog.getByRole('radio', { name: /Por enlace/ }).click();

    await expect(dialog).toHaveAccessibleDescription('No se sabe quién puede ver el viaje ahora.');
    await expect(dialog.getByRole('alert')).toContainText('Vuelve a elegir quién puede verlo.');
    await expect(dialog.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Compartir', exact: true, includeHidden: true })).toHaveCount(1);

    server.cut = null;
    server.fails.read = false;
    await dialog.getByRole('radio', { name: /Privado/ }).click();
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    expect(server.visibility).toBe('PRIVATE');
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toBeEnabled();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('en un viaje privado, «Copiar enlace» espera a la lista y, si falla, avisa con cautela y deja seguir', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    server.fails.list = true;
    let release = () => {};
    server.holdList = new Promise((resolve) => (release = resolve));
    const dialog = await openDialog(page);
    const copy = dialog.getByRole('button', { name: 'Copiar enlace' });
    await expect(copy).toBeDisabled();
    await expect(dialog.getByText('también volverán a funcionar')).toHaveCount(0);
    release();
    await expect(dialog.getByText('Si ya habías creado enlaces, también volverán a funcionar.')).toBeVisible();
    await copy.click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(server.visibility).toBe('LINK');
  });

  test('a medias de copiar, ni se copia otra vez ni se cambia la visibilidad', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    let release = () => {};
    server.hold = new Promise((resolve) => (release = resolve));
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await dialog.getByRole('button', { name: 'Copiando…' }).click();
    await expect(dialog.getByRole('radio', { name: /Público/ })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Crear enlace' })).toBeDisabled();
    release();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeEnabled();
    expect(server.creations).toEqual(['NEVER']);
    expect(server.patches).toHaveLength(1);
  });

  test('pulsar dos veces no crea dos enlaces; tras revocarlo, el siguiente es nuevo', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Copiar enlace' }).dblclick();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(server.creations).toEqual(['NEVER']);

    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await page.getByRole('button', { name: /^Compartir/ }).click();
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(await clipboardText(page)).toContain(`/s/${TOKEN}`);
    expect(server.creations).toEqual(['NEVER']);

    await dialog.getByRole('button', { name: 'Opciones' }).click();
    await dialog.getByRole('button', { name: 'Revocar' }).click();
    await expect(dialog.getByText('Revocado: ya no abre')).toBeVisible();
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(server.creations).toEqual(['NEVER', 'NEVER']);
  });

  test('en un viaje público copia su dirección, sin crear enlaces', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const server = await mockApi(page);
    server.visibility = 'PUBLIC';
    const dialog = await openDialog(page);
    await expect(dialog).toHaveAccessibleDescription('Cualquiera puede verlo.');
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    await expect(dialog.getByRole('button', { name: 'Enlace copiado' })).toBeVisible();
    expect(await clipboardText(page)).toBe(`${new URL(page.url()).origin}/t/islandia-corta`);
    expect(server.creations).toEqual([]);
    expect(server.patches).toEqual([]);
  });

  test('si el navegador no deja copiar, la dirección queda seleccionada', async ({ page }) => {
    await page.addInitScript(() => {
      const refuse = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: refuse, writeText: refuse } });
    });
    await mockApi(page);
    const dialog = await openDialog(page);
    await dialog.getByRole('button', { name: 'Copiar enlace' }).click();
    const address = dialog.getByLabel('Dirección para copiar');
    await expect(address).toHaveValue(new RegExp(`/s/${TOKEN}$`));
    await expect(address).toBeFocused();
    expect(await address.evaluate((input: HTMLInputElement) => (input.selectionEnd ?? 0) - (input.selectionStart ?? 0) === input.value.length)).toBe(true);
  });

  test('un viaje sin paradas no ofrece copiar el enlace', async ({ page }) => {
    const server = await mockApi(page);
    server.empty = true;
    const dialog = await openDialog(page);
    await expect(dialog).toHaveAccessibleDescription('Añade una parada y podrás compartirlo.');
    await expect(dialog.getByRole('button', { name: 'Copiar enlace' })).toHaveCount(0);
  });
});
