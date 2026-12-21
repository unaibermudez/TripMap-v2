import { test, expect, type Page } from '@playwright/test';

interface Trip {
  id: string;
  kind: 'JOURNEY' | 'TEMPLATE';
  slug: string;
  startDate: string | null;
  stopCount: number;
  title: string;
  updatedAt: string;
  version: number;
  visibility: 'PRIVATE' | 'LINK' | 'PUBLIC';
}

const trip = (id: string, title: string, visibility: Trip['visibility'] = 'PRIVATE'): Trip => ({
  id,
  kind: 'JOURNEY',
  slug: title.toLowerCase(),
  startDate: null,
  stopCount: 3,
  title,
  updatedAt: '2026-05-01T10:00:00Z',
  version: 1,
  visibility,
});

/** La API simulada de «Mis viajes»: sesión iniciada, lista editable y registro de lo creado y borrado. */
async function mockApi(page: Page, trips: Trip[]) {
  const calls = { created: [] as unknown[], deleted: [] as string[] };
  const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return route.fulfill(json(200, { google: false }));
    if (path === '/auth/refresh') return route.fulfill(json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }));
    if (path === '/me') return route.fulfill(json(200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] }));
    if (path === '/trips' && method === 'GET') return route.fulfill(json(200, { items: trips, page: 0, size: 100, totalItems: trips.length }));
    if (path === '/trips' && method === 'POST') {
      const body = request.postDataJSON() as Pick<Trip, 'title' | 'kind' | 'visibility'>;
      calls.created.push(body);
      return route.fulfill(json(201, { ...trip('new', body.title), ...body }));
    }
    const match = /^\/trips\/(.+)$/.exec(path);
    if (match !== null && method === 'DELETE') {
      calls.deleted.push(match[1] ?? '');
      trips.splice(trips.findIndex((t) => t.id === match[1]), 1);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill(json(404, { status: 404, title: 'Not Found' }));
  });
  return calls;
}

const row = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });

test('el menú de la fila se maneja con teclado y Escape devuelve el foco al botón', async ({ page }) => {
  await mockApi(page, [trip('1', 'Islandia', 'PUBLIC'), trip('2', 'Lisboa')]);
  await page.goto('/mis-viajes');
  const button = row(page, 'Islandia').getByRole('button', { name: 'Más acciones de Islandia' });
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await button.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'Más acciones de Islandia' });
  await expect(menu).toBeVisible();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const items = menu.getByRole('menuitem');
  // En escritorio Editar y Ver son botones de la fila; en móvil entran en el menú.
  const names = await items.evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).map((e) => e.textContent));
  expect(names.slice(-2)).toEqual(['Ver público', 'Borrar']);
  const first = items.filter({ visible: true }).first();
  await expect(first).toBeFocused();
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem', { name: 'Borrar' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(page).toHaveURL(/\/mis-viajes$/);
});

test('toda la fila lleva al editor', async ({ page }) => {
  await mockApi(page, [trip('1', 'Islandia')]);
  await page.goto('/mis-viajes');
  await row(page, 'Islandia').click({ position: { x: 300, y: 10 } });
  await expect(page).toHaveURL(/\/mis-viajes\/1\/editar$/);
});

test('borrar pide confirmación; cancelar y Escape no borran', async ({ page }) => {
  const calls = await mockApi(page, [trip('1', 'Islandia'), trip('2', 'Lisboa')]);
  await page.goto('/mis-viajes');
  const open = async () => {
    await row(page, 'Lisboa').getByRole('button', { name: 'Más acciones de Lisboa' }).click();
    await page.getByRole('menuitem', { name: 'Borrar' }).click();
    return page.getByRole('alertdialog', { name: '¿Borrar este viaje?' });
  };
  let dialog = await open();
  await expect(dialog).toContainText('«Lisboa»');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  dialog = await open();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(calls.deleted).toEqual([]);
  await expect(row(page, 'Lisboa')).toBeVisible();

  dialog = await open();
  await dialog.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(row(page, 'Lisboa')).toHaveCount(0);
  await expect(row(page, 'Islandia')).toBeVisible();
  expect(calls.deleted).toEqual(['2']);
});

test('sin viajes: estado vacío con CTA y salida al catálogo', async ({ page }) => {
  await mockApi(page, []);
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver itinerarios' })).toHaveAttribute('href', '/#catalogo');
  await page.getByRole('button', { name: 'Crear mi primer viaje' }).click();
  await expect(page.getByRole('dialog', { name: 'Nuevo viaje' })).toBeVisible();
});

test('el diálogo de nuevo viaje: ?nuevo=1 lo abre, radios con grupo, Escape cierra y crea con lo elegido', async ({ page }) => {
  const calls = await mockApi(page, [trip('1', 'Islandia')]);
  await page.goto('/mis-viajes?nuevo=1');
  const dialog = page.getByRole('dialog', { name: 'Nuevo viaje' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/mis-viajes$/);
  await expect(dialog.getByRole('textbox', { name: 'Título' })).toBeFocused();
  await expect(dialog.getByRole('group', { name: '¿Qué es?' }).getByRole('radio')).toHaveCount(2);
  await expect(dialog.getByRole('group', { name: 'Visibilidad' }).getByRole('radio', { name: 'Privado' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Nuevo viaje' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Título' })).toHaveValue('');
  await dialog.getByRole('textbox', { name: 'Título' }).fill('Ruta del Cantábrico');
  await dialog.getByRole('radio', { name: 'Itinerario' }).check();
  await dialog.getByRole('radio', { name: 'Público' }).check();
  await dialog.getByRole('button', { name: 'Crear viaje' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/new\/editar$/);
  expect(calls.created).toEqual([{ title: 'Ruta del Cantábrico', kind: 'TEMPLATE', visibility: 'PUBLIC' }]);
});

for (const width of [360, 390]) {
  test(`a ${width} px la lista y el diálogo no desbordan`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(page, [trip('1', 'Una expedición larguísima por los fiordos del norte de Islandia con nombre interminable', 'PUBLIC'), trip('2', 'Lisboa')]);
    await page.goto('/mis-viajes');
    await expect(row(page, 'Lisboa')).toBeVisible();
    const overflow = () => page.evaluate(() => document.querySelector('main')!.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await row(page, 'Lisboa').getByRole('button', { name: 'Más acciones de Lisboa' }).click();
    const box = await page.getByRole('menu').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Nuevo viaje' }).click();
    const dialog = await page.getByRole('dialog', { name: 'Nuevo viaje' }).boundingBox();
    expect(dialog!.x).toBeGreaterThanOrEqual(0);
    expect(dialog!.x + dialog!.width).toBeLessThanOrEqual(width);
  });
}
