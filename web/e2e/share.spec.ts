import { test as base, expect, type Page, type Route } from '@playwright/test';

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
}

function trip(server: Server) {
  return {
    id: 't1',
    slug: 'islandia-corta',
    title: 'Islandia corta',
    description: null,
    kind: 'JOURNEY',
    visibility: server.visibility,
    startDate: null,
    featured: false,
    version: server.version,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    canEdit: true,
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
    if (path === '/trips/t1' && method === 'GET') return json(route, 200, trip(server), { ETag: `"${server.version}"` });
    if (path === '/me/verify-email') {
      server.resends += 1;
      return route.fulfill({ status: 202 });
    }
    if (path === '/trips/t1' && method === 'PATCH' && server.unverified) {
      return json(route, 403, { type: 'urn:tripmap:problem:email-not-verified', status: 403, title: 'Correo sin verificar' });
    }
    if (path === '/trips/t1' && method === 'PATCH') {
      const body = request.postDataJSON() as { visibility?: string };
      server.patches.push({ ifMatch: request.headers()['if-match'], body });
      if (body.visibility !== undefined) server.visibility = body.visibility;
      server.version += 1;
      return json(route, 200, trip(server), { ETag: `"${server.version}"` });
    }
    if (path === '/trips/t1/itinerary' && method === 'GET') return json(route, 200, ITINERARY, { ETag: `"${server.version}"` });
    if (path === '/trips/t1/share-links' && method === 'GET') return json(route, 200, server.links);
    if (path === '/trips/t1/share-links' && method === 'POST') {
      const { expiry } = request.postDataJSON() as { expiry: string };
      server.creations.push(expiry);
      const link: Link = { id: `l${server.links.length}`, status: 'ACTIVE', createdAt: '2026-12-15T10:00:00Z', expiresAt: expiry === 'NEVER' ? null : '2099-01-01T00:00:00Z', revokedAt: null };
      server.links.unshift(link);
      return json(route, 201, { link, token: TOKEN });
    }
    const revoke = /^\/trips\/t1\/share-links\/(.+)$/.exec(path);
    if (revoke !== null && method === 'DELETE') {
      const link = server.links.find((item) => item.id === revoke[1]);
      if (link !== undefined) link.status = 'REVOKED';
      return route.fulfill({ status: 204 });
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
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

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
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await expect(dialog.getByText('Mientras el viaje sea privado, ningún enlace abre.')).toBeVisible();

    // Controlado: se marca cuando el servidor confirma, no al hacer clic.
    await dialog.getByRole('radio', { name: /Por enlace/ }).click();
    await expect(dialog.getByRole('radio', { name: /Por enlace/ })).toBeChecked();
    expect(server.patches).toEqual([{ ifMatch: '"1"', body: { visibility: 'LINK' } }]);
    await expect(dialog.getByText('Mientras el viaje sea privado')).toBeHidden();

    await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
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
    await dialog.getByRole('radio', { name: /Público/ }).click();

    await expect(dialog.getByRole('alert')).toContainText('Verifica tu correo para publicar');
    await expect(dialog.getByRole('radio', { name: /Privado/ })).toBeChecked();
    await dialog.getByRole('button', { name: 'Reenviar el enlace' }).click();
    await expect(dialog.getByRole('status')).toContainText('Te hemos enviado otro correo');
    expect(server.resends).toBe(1);
  });

  test('crea un enlace, enseña la dirección una sola vez y lo revoca', async ({ page }) => {
    const server = await mockApi(page);
    await page.goto('/mis-viajes/t1/editar');
    await page.getByRole('button', { name: /^Compartir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir Islandia corta' });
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
    await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await page.getByRole('button', { name: /^Compartir/ }).click();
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
    await expect(dialog).toHaveAccessibleDescription('Quién puede verlo');
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Cerrar el diálogo' }).click();
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  });
});
