import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-12-31T12:00:00');
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000).toISOString();

const trip = (id: string, title: string, visibility = 'PRIVATE') => ({
  id,
  idea: false,
  slug: id,
  startDate: null,
  stopCount: 3,
  title,
  updatedAt: '2026-12-01T10:00:00Z',
  version: 1,
  visibility,
});

const trashed = (id: string, title: string, daysLeft: number) => ({
  id,
  title,
  startDate: null,
  deletedAt: day(daysLeft - 30),
  purgeAt: day(daysLeft),
  stopCount: 3,
  days: 5,
  coverSrc: null,
  coverWidth: null,
  coverHeight: null,
  coverFocus: null,
  trace: [],
});

interface Setup {
  trips?: ReturnType<typeof trip>[];
  trash?: ReturnType<typeof trashed>[];
  trashFails?: boolean;
  anonymous?: boolean;
  atLimit?: boolean;
}

/** La API simulada de la papelera: borrar, recuperar y purgar mueven de verdad los viajes. */
async function mockApi(page: Page, { trips = [], trash = [], trashFails = false, anonymous = false, atLimit = false }: Setup) {
  const calls = { restored: [] as string[], purged: [] as string[] };
  const state = { trips: [...trips], trash: [...trash] };
  await page.clock.install({ time: NOW });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return route.fulfill({ json: { google: false } });
    if (path === '/auth/refresh') {
      return anonymous ? route.fulfill({ status: 401, json: { status: 401 } }) : route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/public/catalog') return route.fulfill({ json: { journeys: [], templates: [] } });
    if (path === '/trips' && method === 'GET') return route.fulfill({ json: { items: state.trips, page: 0, size: 100, totalItems: state.trips.length } });
    if (path === '/trips' && method === 'POST' && atLimit) {
      return route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'urn:tripmap:problem:quota-exceeded', title: 'Cuota superada', status: 409, detail: 'Has llegado al límite de tu cuenta (20).', resource: 'trips', limit: 20 }),
      });
    }
    if (path === '/trips/trash') {
      return trashFails ? route.fulfill({ status: 500, json: { status: 500 } }) : route.fulfill({ json: { retentionDays: 30, items: state.trash } });
    }
    const restore = /^\/trips\/trash\/([^/]+)\/restore$/.exec(path);
    const purge = /^\/trips\/trash\/([^/]+)$/.exec(path);
    const id = restore?.[1] ?? purge?.[1];
    if (id !== undefined) {
      (restore === null ? calls.purged : calls.restored).push(id);
      const found = state.trash.find((t) => t.id === id);
      if (found === undefined) return route.fulfill({ status: 404, json: { status: 404 } });
      state.trash = state.trash.filter((t) => t.id !== id);
      if (restore === null) return route.fulfill({ status: 204 });
      state.trips.push(trip(id, found.title));
      return route.fulfill({ json: { ...trip(id, found.title), canEdit: true }, headers: { ETag: '"2"' } });
    }
    const own = /^\/trips\/([^/]+)$/.exec(path);
    if (own !== null && method === 'DELETE') {
      const found = state.trips.find((t) => t.id === own[1]);
      state.trips = state.trips.filter((t) => t.id !== own[1]);
      if (found !== undefined) state.trash.unshift(trashed(found.id, found.title, 30));
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
  return { calls, state };
}

const row = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });
const trashLink = (page: Page) => page.getByRole('link', { name: /^Papelera ·/ });
const toast = (page: Page) => page.getByRole('status').filter({ hasText: /papelera|recuperado/ });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function askDelete(page: Page, title: string) {
  await row(page, title).getByRole('button', { name: `Más acciones de ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Borrar' }).click();
  return page.getByRole('alertdialog', { name: '¿Borrar este viaje?' });
}

test('«Mis viajes» enlaza la papelera solo si tiene algo, también sin viajes', async ({ page }) => {
  await mockApi(page, { trash: [trashed('a', 'Japón', 28)] });
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  await expect(trashLink(page)).toHaveText('Papelera · 1 viaje');
  await trashLink(page).click();
  await expect(page).toHaveURL(/\/mis-viajes\/papelera$/);
  await expect(heading(page, 'Papelera')).toBeVisible();
});

for (const [name, setup] of [
  ['vacía', {}],
  ['que no se puede leer', { trashFails: true }],
] as const) {
  test(`con la papelera ${name}, «Mis viajes» se ve sin el enlace`, async ({ page }) => {
    await mockApi(page, { trips: [trip('1', 'Islandia')], ...setup });
    const answered = page.waitForResponse('**/api/v1/trips/trash');
    await page.goto('/mis-viajes');
    await answered;
    await expect(row(page, 'Islandia')).toBeVisible();
    await expect(trashLink(page)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

test('al borrar con el puntero sale el aviso, que se va solo salvo con el puntero encima', async ({ page }) => {
  await mockApi(page, { trips: [trip('1', 'Islandia'), trip('2', 'Lisboa')] });
  await page.goto('/mis-viajes');
  const dialog = await askDelete(page, 'Lisboa');
  await expect(dialog).toContainText('«Lisboa» irá a la papelera y podrás recuperarlo durante 30 días. Si lo compartiste, sus enlaces dejan de funcionar.');
  await dialog.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(toast(page)).toContainText('«Lisboa», en la papelera');
  await expect(row(page, 'Lisboa')).toHaveCount(0);
  await expect(trashLink(page)).toHaveText('Papelera · 1 viaje');
  await expect(heading(page, 'Mis viajes')).toBeFocused();
  await toast(page).getByText('en la papelera').hover();
  await page.clock.fastForward(20_000);
  await expect(toast(page).getByRole('button', { name: 'Deshacer' })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.fastForward(8_000);
  await expect(toast(page)).toHaveCount(0);
});

test('con teclado, el foco va a «Deshacer», el aviso espera y al deshacer el viaje vuelve privado', async ({ page }) => {
  const { calls } = await mockApi(page, { trips: [trip('1', 'Islandia'), trip('2', 'Lisboa', 'PUBLIC')] });
  await page.goto('/mis-viajes');
  await row(page, 'Lisboa').getByRole('button', { name: 'Más acciones de Lisboa' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('button', { name: 'Sí, borrar' });
  await confirm.focus();
  await page.keyboard.press('Enter');
  const undo = page.getByRole('button', { name: 'Deshacer' });
  await expect(undo).toBeFocused();
  await page.clock.fastForward(60_000);
  await expect(undo).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toast(page)).toContainText('«Lisboa», recuperado como privado.');
  await expect(toast(page)).toContainText('Si lo tenías compartido, compártelo otra vez.');
  await expect(toast(page).getByRole('link', { name: 'Abrir' })).toBeFocused();
  await expect(toast(page).getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', '/mis-viajes/2/editar');
  await expect(row(page, 'Lisboa')).toContainText('Privado');
  await expect(trashLink(page)).toHaveCount(0);
  expect(calls.restored).toEqual(['2']);
});

test('la papelera dice cuánto le queda a cada viaje y recuperar pasa el foco al siguiente', async ({ page }) => {
  const { calls } = await mockApi(page, { trash: [trashed('a', 'Japón', 28), trashed('b', 'Dolomitas', 1), trashed('c', 'Marruecos', 0)] });
  await page.goto('/mis-viajes/papelera');
  await expect(page.getByText('Los viajes borrados se guardan 30 días.')).toBeVisible();
  await expect(row(page, 'Japón')).toContainText('Se borra en 28 días');
  await expect(row(page, 'Japón')).toContainText('5 días · 3 paradas');
  await expect(row(page, 'Dolomitas')).toContainText('Se borra mañana');
  await expect(row(page, 'Marruecos')).toContainText('Se borra hoy');
  await row(page, 'Japón').getByRole('button', { name: 'Recuperar Japón' }).dblclick();
  await expect(row(page, 'Japón')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recuperar Dolomitas' })).toBeFocused();
  await expect(toast(page)).toContainText('«Japón», recuperado como privado.');
  expect(calls.restored).toEqual(['a']);
});

test('borrar para siempre pide confirmación y, sin nada más, la papelera queda vacía', async ({ page }) => {
  const { calls } = await mockApi(page, { trash: [trashed('a', 'Japón', 28)] });
  await page.goto('/mis-viajes/papelera');
  const open = page.getByRole('button', { name: 'Borrar para siempre Japón' });
  await open.click();
  const dialog = page.getByRole('alertdialog', { name: '¿Borrarlo para siempre?' });
  await expect(dialog).toContainText('No hay vuelta atrás');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  expect(calls.purged).toEqual([]);
  await open.click();
  await dialog.getByRole('button', { name: 'Borrar para siempre' }).click();
  await expect(page.getByRole('heading', { name: 'La papelera está vacía' })).toBeVisible();
  await expect(heading(page, 'Papelera')).toBeFocused();
  await expect(page.getByRole('link', { name: 'Volver a Mis viajes' })).toHaveAttribute('href', '/mis-viajes');
  expect(calls.purged).toEqual(['a']);
});

for (const action of ['Recuperar', 'Borrar para siempre'] as const) {
  test(`«${action}» un viaje que ya no está lo explica y refresca la lista`, async ({ page }) => {
    const { state } = await mockApi(page, { trash: [trashed('a', 'Japón', 28), trashed('b', 'Dolomitas', 12)] });
    await page.goto('/mis-viajes/papelera');
    await expect(row(page, 'Japón')).toBeVisible();
    state.trash = state.trash.filter((t) => t.id !== 'a');
    await page.getByRole('button', { name: `${action} Japón` }).click();
    if (action === 'Borrar para siempre') await page.getByRole('alertdialog').getByRole('button', { name: action }).click();
    await expect(page.getByRole('alert')).toHaveText('Ese viaje ya no está en la papelera.');
    await expect(row(page, 'Japón')).toHaveCount(0);
    await expect(row(page, 'Dolomitas')).toBeVisible();
  });
}

test('en el límite de viajes, el error recuerda la papelera y lleva a ella', async ({ page }) => {
  await mockApi(page, { trips: [trip('1', 'Islandia')], atLimit: true });
  await page.goto('/mis-viajes');
  await page.getByRole('main').getByRole('button', { name: 'Nuevo viaje' }).click();
  await expect(page.getByRole('alert')).toContainText('límite de tu cuenta (20)');
  await expect(page.getByText('Los viajes de la papelera también cuentan.')).toBeVisible();
  await page.getByRole('link', { name: 'Ir a la papelera' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/papelera$/);
});

test('la papelera pide sesión', async ({ page }) => {
  await mockApi(page, { anonymous: true });
  await page.goto('/mis-viajes/papelera');
  await expect(page).toHaveURL(/\/login\?next=%2Fmis-viajes%2Fpapelera$/);
});
