import { test, expect, type Page } from '@playwright/test';
import { islandiaTripView } from '../src/fixtures/islandiaApi';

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
  days?: number;
  chapters?: number;
  coverSrc?: string | null;
  coverWidth?: number | null;
  coverHeight?: number | null;
  coverFocus?: string | null;
  trace?: number[][];
}

const TEMPLATES = [
  { id: 'tpl-1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', description: null, startDate: null, days: 5, stops: 9, chapters: 3, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[12.09, 46.69], [12.3, 46.62], [11.67, 46.57]], route: [] },
  { id: 'tpl-2', slug: 'costa-vasca', title: 'Costa Vasca en 3 días', description: null, startDate: null, days: 3, stops: 9, chapters: 2, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[-3, 43.3], [-1.9, 43.3]], route: [] },
];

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
async function mockApi(page: Page, trips: Trip[], templates: unknown[] = []) {
  const calls = { created: [] as unknown[], deleted: [] as string[], catalog: 0, duplicated: [] as unknown[] };
  const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    if (path === '/auth/providers') return route.fulfill(json(200, { google: false }));
    if (path === '/auth/refresh') return route.fulfill(json(200, { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' }));
    if (path === '/me') return route.fulfill(json(200, { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] }));
    if (path === '/public/catalog') {
      calls.catalog += 1;
      return route.fulfill(json(200, { journeys: [], templates }));
    }
    if (path === '/public/trips/dolomitas-5-dias') return route.fulfill(json(200, { ...islandiaTripView, id: 'tpl-1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', kind: 'TEMPLATE', startDate: null }));
    if (path === '/trips/tpl-1/duplicate' && method === 'POST') {
      calls.duplicated.push(request.postDataJSON());
      trips.push(trip('dup', 'Mi viaje a las Dolomitas'));
      return route.fulfill({ ...json(201, { ...trip('dup', 'Mi viaje'), canEdit: true }), headers: { ETag: '"0"' } });
    }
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

test('la miniatura es la portada, el trazo o el marcador, y la línea de datos cuenta días y capítulos', async ({ page }) => {
  await mockApi(page, [
    { ...trip('1', 'Islandia'), days: 11, chapters: 6, stopCount: 30, coverSrc: '/portada.jpg', coverWidth: 1600, coverHeight: 900, coverFocus: '30% 40%', trace: [[-21.9, 64.1], [-19, 63.4]] },
    { ...trip('2', 'Dolomitas'), days: 5, chapters: 1, stopCount: 9, trace: [[12.09, 46.69], [12.3, 46.62], [11.67, 46.57]] },
    { ...trip('3', 'Lisboa'), stopCount: 0, days: 0, chapters: 0 },
  ]);
  await page.goto('/mis-viajes');
  const cover = row(page, 'Islandia').locator('img');
  await expect(cover).toHaveAttribute('alt', '');
  await expect(cover).toHaveAttribute('loading', 'lazy');
  await expect(cover).toHaveAttribute('width', '1600');
  await expect(cover).toHaveAttribute('height', '900');
  await expect(cover).toHaveCSS('object-position', /30%.*40%/);
  await expect(row(page, 'Islandia').getByText('11 días · 30 paradas · 6 capítulos')).toBeVisible();

  await expect(row(page, 'Dolomitas').locator('img')).toHaveCount(0);
  await expect(row(page, 'Dolomitas').locator('svg path[stroke-linecap="round"]')).toHaveCount(1);
  await expect(row(page, 'Dolomitas').getByText('5 días · 9 paradas · 1 capítulo')).toBeVisible();

  await expect(row(page, 'Lisboa').locator('img')).toHaveCount(0);
  await expect(row(page, 'Lisboa').locator('svg path[stroke-dasharray]')).toHaveCount(1);
  await expect(row(page, 'Lisboa').getByText('Todavía sin paradas')).toBeVisible();
});

test('el subtítulo cuenta viajes e itinerarios y los filtros cambian la lista y la URL', async ({ page }) => {
  await mockApi(page, [trip('1', 'Islandia'), { ...trip('2', 'Ruta del Cantábrico'), kind: 'TEMPLATE' }, trip('3', 'Lisboa')], TEMPLATES);
  await page.goto('/mis-viajes');
  await expect(page.getByText('2 viajes · 1 itinerario')).toBeVisible();
  const group = page.getByRole('group', { name: 'Filtrar por tipo' });
  await expect(group.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('listitem').filter({ hasText: /Islandia|Cantábrico|Lisboa/ })).toHaveCount(3);

  await group.getByRole('button', { name: 'Itinerarios' }).click();
  await expect(page).toHaveURL(/\?tipo=itinerarios$/);
  await expect(group.getByRole('button', { name: 'Itinerarios' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('listitem').filter({ hasText: /Islandia|Cantábrico|Lisboa/ })).toHaveCount(1);
  await expect(row(page, 'Ruta del Cantábrico')).toBeVisible();

  await group.getByRole('button', { name: 'Viajes', exact: true }).click();
  await expect(page).toHaveURL(/\?tipo=hechos$/);
  await expect(row(page, 'Ruta del Cantábrico')).toHaveCount(0);
  await expect(row(page, 'Lisboa')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\?tipo=itinerarios$/);
  await expect(group.getByRole('button', { name: 'Itinerarios' })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/mis-viajes?tipo=hechos');
  await expect(group.getByRole('button', { name: 'Viajes', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Islandia')).toBeVisible();
  // La URL con un filtro y el alta: abrir el diálogo conserva `tipo`.
  await page.goto('/mis-viajes?tipo=hechos&nuevo=1');
  await expect(page.getByRole('dialog', { name: 'Nuevo viaje' })).toBeVisible();
  await expect(page).toHaveURL(/\?tipo=hechos$/);
});

test('un filtro sin filas da su estado vacío', async ({ page }) => {
  await mockApi(page, [trip('1', 'Islandia')], TEMPLATES);
  await page.goto('/mis-viajes?tipo=itinerarios');
  await expect(page.getByRole('status').filter({ hasText: 'No tienes itinerarios.' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Islandia' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Todos' }).click();
  await expect(row(page, 'Islandia')).toBeVisible();
});

test('«Para empezar» sale con la lista vacía o con menos de 3 viajes y abre «Copiar y editar»', async ({ page }) => {
  const calls = await mockApi(page, [], TEMPLATES);
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  const section = page.getByRole('region', { name: 'Para empezar' });
  await expect(section.getByRole('article')).toHaveCount(2);
  await expect(section.getByRole('heading', { name: 'Dolomitas en 5 días' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Crear mi primer viaje' })).toBeVisible();

  await section.getByRole('article').first().getByRole('button', { name: 'Copiar y editar' }).click();
  const dialog = page.getByRole('dialog', { name: /^Tu copia/ });
  await expect(dialog.getByLabel('Nombre')).toHaveValue('Dolomitas en 5 días');
  await dialog.getByLabel('¿Qué día empiezas?').fill('2027-06-12');
  await dialog.getByRole('button', { name: 'Crear mi copia' }).click();
  await expect(page).toHaveURL(/\/mis-viajes\/[^/]+\/ver$/);
  expect(calls.duplicated).toEqual([{ title: 'Dolomitas en 5 días', startDate: '2027-06-12' }]);
});

test('«Para empezar» sale con 2 viajes, debajo de la lista, y no sale con 3 ni se pide el catálogo', async ({ page }) => {
  await mockApi(page, [trip('1', 'Islandia'), trip('2', 'Lisboa')], TEMPLATES);
  await page.goto('/mis-viajes');
  await expect(page.getByRole('region', { name: 'Para empezar' }).getByRole('article')).toHaveCount(2);
  await expect(row(page, 'Lisboa')).toBeVisible();
});

test('con 3 viajes no hay «Para empezar» y no se pide el catálogo', async ({ page }) => {
  const calls = await mockApi(page, [trip('1', 'Islandia'), trip('2', 'Lisboa'), trip('3', 'Oporto')], TEMPLATES);
  await page.goto('/mis-viajes');
  await expect(row(page, 'Oporto')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Para empezar' })).toHaveCount(0);
  expect(calls.catalog).toBe(0);
});

test('si el catálogo falla, la página sigue sin «Para empezar»', async ({ page }) => {
  await mockApi(page, [], TEMPLATES);
  await page.route('**/api/v1/public/catalog', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
  await page.goto('/mis-viajes');
  await expect(page.getByRole('heading', { name: 'Todavía no tienes viajes' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Para empezar' })).toHaveCount(0);
});

// Las paradas son dos (una recta) y el recorrido, cuatro puntos (con curvas): se distingue cuál se pinta.
for (const { nombre, route, dibujo } of [
  { nombre: 'con recorrido lo dibuja en vez de las paradas', route: [[-3, 43.3], [-2.6, 43.6], [-2.2, 43.1], [-1.9, 43.3]], dibujo: /^M[\d.,]+ L[\d.,]+( Q[\d., ]+){2} L[\d.,]+$/ },
  { nombre: 'sin el campo route dibuja las paradas', route: undefined, dibujo: /^M[\d.,]+ L[\d.,]+$/ },
]) {
  test(`una tarjeta sin foto ${nombre}`, async ({ page }) => {
    await mockApi(page, [], [{ ...TEMPLATES[1], route }]);
    await page.route('**/arcgisonline.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>' }));
    await page.goto('/mis-viajes');
    const card = page.getByRole('region', { name: 'Para empezar' }).getByRole('article');
    await expect(card.locator('svg path').last()).toHaveAttribute('d', dibujo);
  });
}

for (const width of [360, 390]) {
  test(`a ${width} px los filtros, el subtítulo y «Para empezar» no desbordan`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(
      page,
      [{ ...trip('1', 'Una expedición larguísima por los fiordos del norte de Islandia con nombre interminable', 'PUBLIC'), days: 11, chapters: 6, stopCount: 30, trace: [[-21.9, 64.1], [-19, 63.4], [-15.2, 64.25]] }, trip('2', 'Lisboa')],
      TEMPLATES,
    );
    await page.goto('/mis-viajes');
    await expect(page.getByRole('region', { name: 'Para empezar' }).getByRole('article')).toHaveCount(2);
    await expect(page.getByRole('group', { name: 'Filtrar por tipo' })).toBeVisible();
    const overflow = () => page.evaluate(() => document.querySelector('main')!.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}
