import { test as base, expect, type Page, type Route } from '@playwright/test';

interface Server {
  calls: string[];
  disabled: boolean;
  published: boolean;
  withdrawn: boolean;
  /** Otros viajes ya retirados, además del que se retira. */
  olderWithdrawn: number;
}

async function mockApi(page: Page, roles: string[]): Promise<Server> {
  const server: Server = { calls: [], disabled: false, published: true, withdrawn: false, olderWithdrawn: 0 };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status < 400 ? 'application/json' : 'application/problem+json', body: JSON.stringify(body) });

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return json(route, 200, { google: false });
    if (path === '/auth/refresh') return json(route, 200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' });
    if (path === '/me') return json(route, 200, { id: 'admin', email: 'admin@example.com', emailVerified: true, roles });
    if (path === '/admin/trips' && method === 'GET') {
      const query = new URL(request.url()).searchParams;
      const onlyWithdrawn = query.get('withdrawn') === 'true';
      const trip = { id: 't1', slug: 'viaje', title: 'Un viaje publicado', idea: false, ownerId: 'u2', updatedAt: '2026-12-01T10:00:00Z' };
      const items = onlyWithdrawn
        ? [
            ...(server.withdrawn ? [trip] : []),
            ...Array.from({ length: server.olderWithdrawn }, (_, i) => ({ ...trip, id: `r${i}`, slug: `r${i}`, title: `Retirado ${i}` })),
          ].map((item) => ({ ...item, visibility: 'PRIVATE', featured: false, withdrawnAt: '2026-12-20T10:00:00Z' }))
        : server.published ? [{ ...trip, visibility: 'PUBLIC', featured: true, withdrawnAt: null }] : [];
      const page = Number(query.get('page') ?? 0);
      return json(route, 200, { items: items.slice(page * 100, (page + 1) * 100), page, size: 100, totalItems: items.length });
    }
    if (path === '/admin/users' && method === 'GET') {
      const items = [
        { id: 'admin', email: 'admin@example.com', role: 'ADMIN', emailVerified: true, disabled: false, createdAt: '2026-12-01T10:00:00Z' },
        { id: 'u2', email: 'otra@example.com', role: 'USER', emailVerified: true, disabled: server.disabled, createdAt: '2026-12-02T10:00:00Z' },
      ];
      return json(route, 200, { items, page: 0, size: 100, totalItems: 2 });
    }
    if (path === '/admin/trips/t1/unpublish' && method === 'POST') {
      server.calls.push('unpublish');
      server.published = false;
      server.withdrawn = true;
      return route.fulfill({ status: 204 });
    }
    if (path === '/admin/trips/t1/allow-publishing' && method === 'POST') {
      server.calls.push('allow');
      server.withdrawn = false;
      return route.fulfill({ status: 204 });
    }
    const user = /^\/admin\/users\/u2\/(disable|enable)$/.exec(path);
    if (user !== null && method === 'POST') {
      server.calls.push(user[1] ?? '');
      server.disabled = user[1] === 'disable';
      return route.fulfill({ status: 204 });
    }
    if (path === '/trips') return json(route, 200, { items: [], page: 0, size: 50, totalItems: 0 });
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

test.describe('administración', () => {
  test('un administrador retira un viaje, permite publicarlo y desactiva y reactiva una cuenta, con confirmación', async ({ page }) => {
    test.skip(test.info().project.name === 'movil', 'El flujo se prueba en escritorio.');
    const server = await mockApi(page, ['ADMIN']);
    await page.goto('/admin');
    await expect(page.getByRole('rowheader', { name: 'Un viaje publicado' })).toBeVisible();

    const published = page.getByRole('region', { name: 'Viajes publicados' });
    const withdrawn = page.getByRole('region', { name: 'Viajes retirados' });
    await expect(withdrawn.getByText('No hay ninguno.')).toBeVisible();

    await page.getByRole('button', { name: 'Retirar Un viaje publicado' }).click();
    const dialog = page.getByRole('alertdialog', { name: '¿Retirar este viaje?' });
    await expect(dialog).toContainText('Su dueño no podrá volver a publicarlo hasta que lo permitas.');
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(server.calls).toEqual([]);
    await page.getByRole('button', { name: 'Retirar Un viaje publicado' }).click();
    await dialog.getByRole('button', { name: 'Sí, retirar' }).click();
    await expect(published.getByText('No hay ninguno.')).toBeVisible();
    await expect(withdrawn.getByRole('row', { name: /Un viaje publicado/ })).toContainText('2026');
    // Permitir no publica nada: sin confirmación, y el viaje no vuelve a los publicados.
    await withdrawn.getByRole('button', { name: 'Permitir publicar Un viaje publicado' }).click();
    await expect(withdrawn.getByText('No hay ninguno.')).toBeVisible();
    await expect(published.getByText('No hay ninguno.')).toBeVisible();

    await page.getByRole('button', { name: 'Desactivar otra@example.com' }).click();
    await page.getByRole('alertdialog', { name: '¿Desactivar esta cuenta?' }).getByRole('button', { name: 'Sí, desactivar' }).click();
    await expect(page.getByRole('cell', { name: 'Desactivada' })).toBeVisible();
    // Reactivar no destruye nada: sin confirmación.
    await page.getByRole('button', { name: 'Reactivar otra@example.com' }).click();
    await expect(page.getByRole('button', { name: 'Desactivar otra@example.com' })).toBeVisible();

    expect(server.calls).toEqual(['unpublish', 'allow', 'disable', 'enable']);
    // Su propia cuenta no tiene botón: no se puede desactivar.
    await expect(page.getByRole('button', { name: /admin@example.com/ })).toHaveCount(0);
  });

  test('con más de cien viajes retirados se llega a todos', async ({ page }) => {
    test.skip(test.info().project.name === 'movil', 'El flujo se prueba en escritorio.');
    const server = await mockApi(page, ['ADMIN']);
    server.olderWithdrawn = 101;
    await page.goto('/admin');
    await expect(page.getByRole('table', { name: 'Viajes retirados' }).getByRole('rowheader')).toHaveCount(101);
    await expect(page.getByRole('button', { name: 'Permitir publicar Retirado 100' })).toBeVisible();
  });

  test('sin red dice que no se ha podido leer, sin quedarse cargando', async ({ page }) => {
    await mockApi(page, ['ADMIN']);
    await page.route('**/api/v1/admin/**', (route) => route.abort());
    await page.goto('/admin');
    await expect(page.getByRole('alert')).toContainText('No se han podido leer');
    await expect(page.getByText('Cargando…')).toHaveCount(0);
  });

  test('si solo fallan los retirados, lo demás se ve', async ({ page }) => {
    await mockApi(page, ['ADMIN']);
    await page.route('**/api/v1/admin/trips?*withdrawn=true*', (route) => route.abort());
    await page.goto('/admin');
    await expect(page.getByRole('alert')).toHaveText('No se han podido leer los viajes retirados.');
    await expect(page.getByRole('rowheader', { name: 'Un viaje publicado' })).toBeVisible();
    await expect(page.getByText('Cargando…')).toHaveCount(0);
  });

  test('lista viajes y cuentas en tablas con encabezados', async ({ page }) => {
    await mockApi(page, ['ADMIN']);
    await page.goto('/admin');

    const trips = page.getByRole('table', { name: 'Viajes publicados' });
    await expect(trips.getByRole('columnheader')).toHaveText(['Título', 'Visibilidad', 'Destacado', 'Actualizado', 'Acciones']);
    await expect(trips.getByRole('row', { name: /Un viaje publicado/ })).toContainText('Destacado');
    const users = page.getByRole('table', { name: 'Cuentas' });
    await expect(users.getByRole('rowheader')).toHaveText(['admin@example.com', 'otra@example.com']);
    await expect(users.getByRole('row', { name: /admin@example.com/ })).toContainText('Administrador');
  });

  for (const width of [360, 390]) {
    test(`a ${width} px la tabla se desplaza sin ensanchar la página`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await mockApi(page, ['ADMIN']);
      await page.goto('/admin');
      await expect(page.getByRole('table', { name: 'Cuentas' })).toBeVisible();

      expect(await page.evaluate(() => { const s = document.querySelector('main')!.closest('.overflow-y-auto')!; return Math.max(s.scrollWidth - s.clientWidth, document.documentElement.scrollWidth - window.innerWidth); })).toBeLessThanOrEqual(0);
      const scroller = page.locator('div.overflow-x-auto').last();
      expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await page.getByRole('button', { name: 'Desactivar otra@example.com' }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: 'Desactivar otra@example.com' })).toBeVisible();
    });
  }

  test('quien no es administrador no ve el enlace y la página le devuelve a sus viajes', async ({ page }) => {
    test.skip(test.info().project.name === 'movil', 'El flujo se prueba en escritorio.');
    await mockApi(page, ['USER']);
    await page.goto('/admin');

    await expect(page).toHaveURL(/mis-viajes/);
    await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Mi cuenta' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Administración' })).toHaveCount(0);
  });
});
