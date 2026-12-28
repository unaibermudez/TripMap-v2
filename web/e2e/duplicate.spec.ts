import { test as base, expect, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** El itinerario del catálogo: el itinerario de Islandia sin fecha de inicio, como un `TEMPLATE`. */
const template = structuredClone(islandiaTripView);
template.id = 'tpl-1';
template.slug = 'dolomitas-5-dias';
template.title = 'Dolomitas en 5 días';
template.kind = 'TEMPLATE';
template.startDate = null;

const CATALOG = {
  journeys: [],
  templates: [{ id: 'tpl-1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', description: null, startDate: null, days: 11, stops: 30, chapters: 6, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[-21.9, 64.1], [-19, 63.4], [-15.2, 64.25]] }],
};

const NEW_TRIP = {
  id: 'new-1', slug: 'mi-viaje-a-las-dolomitas', title: 'Mi viaje a las Dolomitas', description: null, kind: 'JOURNEY', visibility: 'PRIVATE', startDate: '2027-06-12',
  featured: false, version: 0, createdAt: '2026-12-15T10:00:00Z', updatedAt: '2026-12-15T10:00:00Z', canEdit: true,
};

interface Server {
  posts: { id: string; body: { title: string; startDate: string } }[];
  reply: 'created' | 'quota';
}

async function mockApi(page: Page, signedIn: boolean): Promise<Server> {
  const server: Server = { posts: [], reply: 'created' };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const json = (status: number, body: unknown, contentType = 'application/json') => route.fulfill({ status, contentType, body: JSON.stringify(body) });
    if (path === '/public/catalog') return json(200, CATALOG);
    if (path === '/public/trips/dolomitas-5-dias') return json(200, template);
    if (path === '/public/trips/dolomitas-5-dias/geometry') return json(200, islandiaTripGeometry, 'application/geo+json');
    if (path === '/auth/providers') return json(200, { google: false });
    if (path === '/auth/refresh') {
      return signedIn ? json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }) : json(401, { status: 401, title: 'Unauthorized' }, 'application/problem+json');
    }
    if (path === '/me') return json(200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] });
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

test.describe('duplicar un itinerario', () => {
  test('desde el catálogo: elige la fecha, ve las fechas de cada capítulo y crea el viaje', async ({ page }) => {
    const server = await mockApi(page, true);
    await page.goto('/');
    await page.getByRole('button', { name: 'Duplicar con mi fecha' }).click();

    const dialog = page.getByRole('dialog', { name: /^Duplicar/ });
    await expect(dialog.getByRole('heading', { name: 'Duplicar «Dolomitas en 5 días»' })).toBeVisible();
    await expect(dialog.getByLabel('Nombre del viaje')).toHaveValue('Dolomitas en 5 días');
    await expect(dialog.getByText('Elige el día 1 y verás las fechas de cada capítulo.')).toBeVisible();

    // Sin fecha no se envía.
    await dialog.getByRole('button', { name: 'Crear mi viaje' }).click();
    await expect(dialog.getByText('Elige el día en que empieza.')).toBeVisible();
    expect(server.posts).toHaveLength(0);

    await dialog.getByLabel('Día 1').fill('2027-06-12');
    await expect(dialog.getByText('12–14 jun 2027')).toBeVisible();
    await expect(dialog.getByText('El viaje, de principio a fin')).toBeVisible();

    await dialog.getByLabel('Nombre del viaje').fill('Mi viaje a las Dolomitas');
    await dialog.getByRole('button', { name: 'Crear mi viaje' }).click();
    await expect(page).toHaveURL(/\/mis-viajes$/);
    expect(server.posts).toEqual([{ id: 'tpl-1', body: { title: 'Mi viaje a las Dolomitas', startDate: '2027-06-12' } }]);
  });

  test('sin sesión lleva al login y vuelve a la misma página', async ({ page }) => {
    const server = await mockApi(page, false);
    await page.goto('/');
    await page.getByRole('button', { name: 'Duplicar con mi fecha' }).click();
    await expect(page).toHaveURL(/\/login\?next=%2F$/);
    expect(server.posts).toHaveLength(0);
  });

  test('un error del servidor, como la cuota, se ve en el diálogo y no cierra nada', async ({ page }) => {
    const server = await mockApi(page, true);
    server.reply = 'quota';
    await page.goto('/');
    await page.getByRole('button', { name: 'Duplicar con mi fecha' }).click();
    const dialog = page.getByRole('dialog', { name: /^Duplicar/ });
    await dialog.getByLabel('Día 1').fill('2027-06-12');
    await dialog.getByRole('button', { name: 'Crear mi viaje' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Has llegado al límite de tu cuenta (20).');
    await expect(page).toHaveURL(/\/$/);
  });

  test('en el visor de el itinerario hay un «Duplicar» que abre el mismo diálogo', async ({ page, isMobile }) => {
    test.skip(isMobile, 'El visor se prueba en escritorio.');
    await mockApi(page, true);
    await page.goto('/t/dolomitas-5-dias');
    await page.getByRole('button', { name: 'Duplicar', exact: true }).click();
    await expect(page.getByRole('dialog', { name: /^Duplicar/ }).getByLabel('Día 1')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  // Los controles del mapa y la tarjeta tapaban «Duplicar» con un título largo.
  for (const width of [360, 390, 768, 1140, 1280]) {
    test(`a ${width} px nada tapa «Duplicar» en el visor`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'El ancho lo pone la prueba.');
      await page.setViewportSize({ width, height: 800 });
      await mockApi(page, true);
      await page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) =>
        route.fulfill({ json: { ...template, title: 'Oeste de Estados Unidos en 15 días' } }),
      );
      await page.goto('/t/dolomitas-5-dias?stop=braies');
      // En móvil «Duplicar» está en la hoja del viaje.
      if (width < 768) await page.getByRole('button', { name: 'Vista general' }).click();
      const duplicate = page.getByRole('button', { name: 'Duplicar', exact: true });
      await expect(duplicate).toBeVisible();
      // En móvil es una píldora: sus esquinas quedan fuera del área que se toca.
      const covered = await duplicate.evaluate(
        (button, inset) => {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          const corners = [left + inset, right - inset].flatMap((x) => [top + inset, bottom - inset].map((y) => [x, y] as const));
          return corners.some(([x, y]) => !button.contains(document.elementFromPoint(x, y)));
        },
        width < 768 ? 14 : 2,
      );
      expect(covered).toBe(false);
      await duplicate.click();
      await expect(page.getByRole('dialog', { name: /^Duplicar/ })).toBeVisible();
    });
  }

  for (const [width, height] of [[360, 640], [390, 844], [667, 375]] as const) {
    test(`en móvil a ${width}×${height} «Duplicar» está en la hoja del viaje y abre el diálogo`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'La hoja del viaje es de móvil.');
      await page.setViewportSize({ width, height });
      await mockApi(page, true);
      await page.goto('/t/dolomitas-5-dias');
      await page.getByRole('button', { name: 'Duplicar', exact: true }).click();
      await expect(page.getByRole('dialog', { name: /^Duplicar/ }).getByLabel('Día 1')).toBeVisible({ timeout: 30_000 });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Duplicar', exact: true })).toBeFocused();
    });
  }

  test('un viaje hecho no ofrece duplicar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'El visor se prueba en escritorio.');
    await mockApi(page, true);
    await page.route('**/api/v1/public/trips/dolomitas-5-dias', (route) => route.fulfill({ json: { ...template, kind: 'JOURNEY', startDate: '2026-04-29' } }));
    await page.goto('/t/dolomitas-5-dias');
    await expect(page.getByRole('heading', { name: 'Dolomitas en 5 días' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Duplicar', exact: true })).toHaveCount(0);
  });
});
