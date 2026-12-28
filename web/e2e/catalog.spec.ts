import { test as base, expect, type Page } from '@playwright/test';

const ISLANDIA = {
  id: 'j1',
  slug: 'islandia-2026',
  title: 'Islandia 2026',
  description: 'La vuelta a la isla en once días.',
  startDate: '2026-04-29',
  days: 11,
  stops: 30,
  chapters: 6,
  trace: [[-21.9, 64.1], [-19.0, 63.4], [-15.2, 64.25], [-16.9, 65.7], [-18.1, 65.7], [-21.9, 64.1]],
  route: [[-21.9, 64.1], [-20.5, 63.8], [-19.0, 63.4], [-15.2, 64.25], [-16.9, 65.7], [-18.1, 65.7], [-21.9, 64.1]],
};

const TEMPLATES = [
  { id: 't1', slug: 'dolomitas-5-dias', title: 'Dolomitas en 5 días', description: null, startDate: null, days: 5, stops: 9, chapters: 3, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[12.09, 46.69], [12.3, 46.62], [11.67, 46.57], [11.35, 46.5]], route: [[12.09, 46.69], [12.3, 46.62], [11.67, 46.57], [11.35, 46.5]] },
  { id: 't2', slug: 'costa-vasca', title: 'Costa Vasca en 3 días', description: null, startDate: null, days: 3, stops: 9, chapters: 2, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[-3, 43.3], [-2.5, 43.4], [-1.9, 43.3]], route: [[-3, 43.3], [-2.5, 43.4], [-1.9, 43.3]] },
];

async function mockCatalog(page: Page, catalog: unknown, status = 200): Promise<void> {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/public/catalog') {
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(catalog) });
    }
    if (path === '/api/v1/auth/providers') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google: false }) });
    // Sin sesión: el servidor responde 204 a un refresh sin cookie.
    if (path === '/api/v1/auth/refresh') return route.fulfill({ status: 401, contentType: 'application/problem+json', body: JSON.stringify({ status: 401, title: 'Unauthorized' }) });
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: JSON.stringify({ status: 404, title: 'Not Found' }) });
  });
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

test.describe('la portada es el catálogo', () => {
  test('explica qué es TripMap y reúne viajes e itinerarios', async ({ page }) => {
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Viajes que se recorren, no que se hojean');
    await expect(page.getByRole('link', { name: 'Abrir Islandia 2026' })).toHaveAttribute('href', '/t/islandia-2026');

    const section = page.getByRole('region', { name: 'Viajes e itinerarios' });
    const hecho = section.getByRole('article').filter({ hasText: 'Islandia 2026' });
    await expect(hecho.getByText('Viaje hecho', { exact: true })).toBeVisible();
    await expect(hecho.getByText('11 días')).toBeVisible();
    await expect(hecho.getByText('30 paradas')).toBeVisible();
    await expect(section.getByRole('link', { name: 'Dolomitas en 5 días' }).first()).toHaveAttribute('href', '/t/dolomitas-5-dias');
    await expect(section.getByText('Itinerario de 5 días')).toBeVisible();
    await expect(section.getByRole('link', { name: /Empezar un viaje/ })).toHaveAttribute('href', '/mis-viajes');
    // Ni la portada ni sus tarjetas desbordan en horizontal.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('sin viajes hechos sigue explicando TripMap y ofrece los itinerarios', async ({ page }) => {
    await mockCatalog(page, { journeys: [], templates: TEMPLATES });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Ver los itinerarios' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('article')).toHaveCount(TEMPLATES.length);
  });

  test('si el catálogo falla, la portada ofrece reintentar', async ({ page }) => {
    await mockCatalog(page, { status: 500, title: 'Internal Server Error' }, 500);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('No se ha podido cargar el catálogo.');
    await expect(page.getByRole('link', { name: 'Reintentar' })).toBeVisible();
    // El hero sigue ahí aunque el catálogo falle.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('con el catálogo vacío avisa y deja crear el propio viaje', async ({ page }) => {
    await mockCatalog(page, { journeys: [], templates: [] });
    await page.goto('/');
    const section = page.getByRole('region', { name: 'Viajes e itinerarios' });
    await expect(section.getByText('Todavía no hay viajes ni itinerarios publicados.')).toBeVisible();
    await expect(section.getByRole('link', { name: /Empezar un viaje/ })).toBeVisible();
  });

  test('mientras carga el catálogo se ve el esqueleto', async ({ page }) => {
    await page.route('**/api/v1/public/catalog', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [ISLANDIA], templates: [] }) });
    });
    await page.route('**/api/v1/auth/**', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: JSON.stringify({ status: 401, title: 'Unauthorized' }) }));
    await page.goto('/');
    await expect(page.getByRole('status').filter({ hasText: 'Cargando el catálogo…' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Viajes e itinerarios' })).toBeVisible();
  });

  test('el hero lleva el mapa, sus dos acciones y los tres pasos', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');
    const hero = page.getByRole('region', { name: 'Viajes que se recorren, no que se hojean' });
    const map = hero.locator('img');
    await expect(map).toHaveAttribute('src', '/auth-mapa.jpg');
    await expect(map).toHaveAttribute('width', '1440');
    await expect(hero.getByRole('link', { name: 'Abrir Islandia 2026' })).toHaveAttribute('href', '/t/islandia-2026');
    await expect(hero.getByRole('link', { name: 'Crear mi viaje' })).toHaveAttribute('href', '/mis-viajes');
    await expect(page.getByRole('list').filter({ hasText: 'Recórrelo' }).getByRole('listitem')).toHaveCount(3);
  });

  test('las tarjetas llevan chip de tipo, portada diferida y «Copiar y editar» solo en itinerarios', async ({ page }) => {
    await mockCatalog(page, {
      journeys: [{ ...ISLANDIA, coverSrc: '/x.jpg', coverWidth: 1600, coverHeight: 900, coverFocus: null }],
      templates: TEMPLATES,
    });
    await page.route('**/x.jpg', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' }));
    await page.goto('/');
    const section = page.getByRole('region', { name: 'Viajes e itinerarios' });
    const hecho = section.getByRole('article').filter({ hasText: 'Islandia 2026' });
    await expect(hecho.locator('img')).toHaveAttribute('loading', 'lazy');
    await expect(hecho.locator('img')).toHaveAttribute('width', '1600');
    await expect(hecho.getByRole('button', { name: 'Copiar y editar' })).toHaveCount(0);
    const itinerario = section.getByRole('article').filter({ hasText: 'Dolomitas en 5 días' });
    await expect(itinerario.getByText('Itinerario', { exact: true })).toBeVisible();
    await expect(itinerario.getByRole('button', { name: 'Copiar y editar' })).toBeVisible();
  });

  for (const { nombre, width, height, dpr, variant } of [
    { nombre: 'escritorio', width: 1440, height: 900, dpr: 1, variant: 'thumb' },
    { nombre: 'móvil denso', width: 390, height: 844, dpr: 3, variant: 'thumb' },
    { nombre: 'escritorio denso', width: 1440, height: 900, dpr: 2, variant: 'large' },
  ]) {
    test.describe(nombre, () => {
      test.use({ viewport: { width, height }, deviceScaleFactor: dpr });

      test(`la tarjeta pide la foto ${variant} en ${nombre}`, async ({ page }) => {
        const src = '/media/00000000-0000-0000-0000-000000000001/large';
        await mockCatalog(page, { journeys: [{ ...ISLANDIA, coverSrc: src, coverWidth: 1600, coverHeight: 900, coverFocus: null }], templates: [] });
        await page.route('**/media/**', (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' }));
        await page.goto('/');
        const img = page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('article').locator('img');
        await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate((el: HTMLImageElement) => new URL(el.currentSrc || el.src).pathname)).toBe(src.replace('large', variant));
      });
    });
  }

  // Las paradas son dos (una recta) y el recorrido, cuatro puntos (con curvas): se distingue cuál se pinta.
  for (const { nombre, route, dibujo } of [
    { nombre: 'con recorrido lo dibuja en vez de las paradas', route: [[-3, 43.3], [-2.6, 43.6], [-2.2, 43.1], [-1.9, 43.3]], dibujo: /^M[\d.,]+ L[\d.,]+( Q[\d., ]+){2} L[\d.,]+$/ },
    { nombre: 'sin el campo route dibuja las paradas', route: undefined, dibujo: /^M[\d.,]+ L[\d.,]+$/ },
  ]) {
    test(`una tarjeta sin foto ${nombre}`, async ({ page }) => {
      await mockCatalog(page, { journeys: [{ ...ISLANDIA, coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, trace: [[-3, 43.3], [-1.9, 43.3]], route }], templates: [] });
      await page.route('**/arcgisonline.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>' }));
      await page.goto('/');
      const card = page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('article');
      await expect(card.locator('svg path').last()).toHaveAttribute('d', dibujo);
    });
  }

  test('una tarjeta lleva al visor del viaje', async ({ page }) => {
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');
    await page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('link', { name: 'Costa Vasca en 3 días' }).first().click();
    await expect(page).toHaveURL(/\/t\/costa-vasca$/);
  });
});

test.describe('filtros del catálogo', () => {
  const todos = { journeys: [ISLANDIA], templates: TEMPLATES };

  async function titles(page: Page): Promise<string[]> {
    return page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('article').getByRole('heading').allTextContents();
  }

  test('«Todos» es el valor por defecto y cada filtro cambia las tarjetas y la URL', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(group.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: 'Viajes hechos' })).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => titles(page)).toEqual(['Islandia 2026', 'Dolomitas en 5 días', 'Costa Vasca en 3 días']);

    await group.getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(page).toHaveURL(/\/\?tipo=hechos$/);
    await expect(group.getByRole('button', { name: 'Viajes hechos' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => titles(page)).toEqual(['Islandia 2026']);

    await group.getByRole('button', { name: 'Itinerarios' }).click();
    await expect(page).toHaveURL(/\/\?tipo=itinerarios$/);
    await expect.poll(() => titles(page)).toEqual(['Dolomitas en 5 días', 'Costa Vasca en 3 días']);

    await group.getByRole('button', { name: 'Todos' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => titles(page)).toHaveLength(3);
  });

  test('«Empezar un viaje» sigue en todos los filtros', async ({ page }) => {
    await mockCatalog(page, todos);
    for (const tipo of ['', '?tipo=hechos', '?tipo=itinerarios']) {
      await page.goto(`/${tipo}`);
      await expect(page.getByRole('region', { name: 'Viajes e itinerarios' }).getByRole('link', { name: /Empezar un viaje/ })).toBeVisible();
    }
  });

  test('la URL se puede enlazar y el botón atrás deshace el cambio', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/?tipo=itinerarios');
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(group.getByRole('button', { name: 'Itinerarios' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => titles(page)).toEqual(['Dolomitas en 5 días', 'Costa Vasca en 3 días']);

    await group.getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(page).toHaveURL(/tipo=hechos/);
    await page.goBack();
    await expect(page).toHaveURL(/tipo=itinerarios/);
    await expect(group.getByRole('button', { name: 'Itinerarios' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => titles(page)).toHaveLength(2);
    await page.goForward();
    await expect.poll(() => titles(page)).toEqual(['Islandia 2026']);
  });

  test('un valor desconocido vale «Todos» y no se vuelve a pedir el catálogo al filtrar', async ({ page }) => {
    let calls = 0;
    await mockCatalog(page, todos);
    await page.route('**/api/v1/public/catalog', (route) => {
      calls += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(todos) });
    });
    await page.goto('/?tipo=raro');
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(group.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    await group.getByRole('button', { name: 'Itinerarios' }).click();
    await expect(page).toHaveURL(/tipo=itinerarios/);
    expect(calls).toBe(1);
  });

  test('solo cambiar de filtro se salta la relectura: el enlace a la portada la repite', async ({ page }) => {
    let calls = 0;
    await mockCatalog(page, todos);
    await page.route('**/api/v1/public/catalog', (route) => {
      calls += 1;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(todos) });
    });
    await page.goto('/?tipo=hechos');
    await expect.poll(() => calls).toBe(1);
    await page.getByRole('group', { name: 'Filtrar por tipo' }).getByRole('button', { name: 'Todos' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(calls).toBe(1);
    // El enlace a «/» estando ya en «/» vuelve a leer el catálogo, como antes.
    await page.getByRole('banner').getByRole('link', { name: /TripMap/ }).first().click();
    await expect.poll(() => calls).toBe(2);
  });

  test('conserva #catalogo al filtrar', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/#catalogo');
    await page.getByRole('group', { name: 'Filtrar por tipo' }).getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(page).toHaveURL(/\/\?tipo=hechos#catalogo$/);
  });

  test('se maneja con el teclado', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    const button = page.getByRole('group', { name: 'Filtrar por tipo' }).getByRole('button', { name: 'Itinerarios' });
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/tipo=itinerarios/);
    await expect(button).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/tipo=hechos/);
  });

  test('sin itinerarios o sin viajes hechos, el filtro lo dice', async ({ page }) => {
    await mockCatalog(page, { journeys: [ISLANDIA], templates: [] });
    await page.goto('/?tipo=itinerarios');
    const section = page.getByRole('region', { name: 'Viajes e itinerarios' });
    await expect(section.getByText('Todavía no hay itinerarios publicados.')).toBeVisible();
    await expect(section.getByRole('article')).toHaveCount(0);
    await expect(section.getByRole('link', { name: /Empezar un viaje/ })).toBeVisible();

    await page.unroute('**/api/v1/**');
    await mockCatalog(page, { journeys: [], templates: TEMPLATES });
    await page.goto('/?tipo=hechos');
    await expect(section.getByText('Todavía no hay viajes hechos publicados.')).toBeVisible();
  });
});

for (const width of [360, 390]) {
  test(`los filtros no desbordan a ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/?tipo=hechos');
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(group.getByRole('button')).toHaveCount(3);
    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector('main')?.parentElement;
      return { page: document.documentElement.scrollWidth - window.innerWidth, scroller: scroller ? scroller.scrollWidth - scroller.clientWidth : 0 };
    });
    expect(overflow).toEqual({ page: 0, scroller: 0 });
    const box = await group.boundingBox();
    expect(box && box.x + box.width <= width).toBe(true);
  });
}

for (const width of [360, 390]) {
  test(`la portada no desborda a ${width} px y el hero usa el mapa móvil`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => page.getByRole('region', { name: 'Viajes que se recorren, no que se hojean' }).locator('img').evaluate((img: HTMLImageElement) => img.currentSrc)).toContain('/home-mapa-movil.jpg');
    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector('main')?.parentElement;
      return { page: document.documentElement.scrollWidth - window.innerWidth, scroller: scroller ? scroller.scrollWidth - scroller.clientWidth : 0 };
    });
    expect(overflow).toEqual({ page: 0, scroller: 0 });
  });
}
