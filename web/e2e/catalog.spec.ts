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

const IMAGE = { status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' };
const TITLE = 'Viajes parada a parada, sobre el mapa';

/** La tarjeta del viaje elegido: en móvil, la única sin `data-idle`. */
const card = (page: Page) => page.locator('article:not([data-idle])');
const catalogRegion = (page: Page) => page.getByRole('region', { name: 'Viajes e itinerarios' });
const row = (page: Page, title: string) => catalogRegion(page).getByRole('listitem').getByRole('button', { name: new RegExp(title) });
const map = (page: Page) => page.getByTestId('home-map');
const route = (page: Page) => page.getByTestId('home-route');

async function mockCatalog(page: Page, catalog: unknown, status = 200, registration = false): Promise<void> {
  await page.route('**/services.arcgisonline.com/**', (request) => request.fulfill(IMAGE));
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/public/catalog') {
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(catalog) });
    }
    if (path === '/api/v1/auth/providers') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ google: false, registration }) });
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

test.describe('la portada es el mapa del viaje elegido', () => {
  const todos = { journeys: [ISLANDIA], templates: TEMPLATES };

  test('se abre con el primer viaje: titular, mapa con atribución, lista y tarjeta', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    await expect(map(page)).toHaveAttribute('href', '/t/islandia-2026');
    await expect(map(page).locator('img')).toHaveAttribute('src', /World_Imagery\/MapServer\/export\?bbox=/);
    await expect(map(page).locator('circle')).toHaveCount(ISLANDIA.trace.length + 1);
    await expect(page.getByText('Imágenes: Esri, Maxar', { exact: false })).toBeVisible();
    await expect(catalogRegion(page).getByRole('listitem')).toHaveCount(3);
    await expect(row(page, 'Islandia 2026')).toHaveAttribute('aria-current', 'true');
    await expect(row(page, 'Islandia 2026')).toContainText('Viaje hecho · 11 días · 30 paradas');
    await expect(card(page).getByRole('heading', { level: 2, name: 'Islandia 2026' })).toBeVisible();
    await expect(card(page).getByRole('link', { name: 'Abrir el viaje' })).toHaveAttribute('href', '/t/islandia-2026');
    await expect(card(page).getByRole('button', { name: 'Copiar y editar' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Condiciones' })).toHaveAttribute('href', '/condiciones');
    await expect(page.getByRole('link', { name: 'Privacidad' })).toHaveAttribute('href', '/privacidad');
  });

  test('sin viajes hechos se abre con el primer itinerario, que se puede copiar', async ({ page }) => {
    await mockCatalog(page, { journeys: [], templates: TEMPLATES });
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-slug', 'dolomitas-5-dias');
    await expect(card(page).getByRole('link', { name: 'Ver el itinerario' })).toHaveAttribute('href', '/t/dolomitas-5-dias');
    await expect(card(page).getByRole('button', { name: 'Copiar y editar' })).toBeVisible();
    await expect(catalogRegion(page).getByRole('listitem')).toHaveCount(TEMPLATES.length);
  });

  test('pulsar una fila cambia el mapa, la tarjeta y lo que se anuncia', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    const before = await route(page).getAttribute('d');

    await row(page, 'Costa Vasca').click();
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');
    await expect(route(page)).not.toHaveAttribute('d', before ?? '');
    await expect(row(page, 'Costa Vasca')).toHaveAttribute('aria-current', 'true');
    await expect(row(page, 'Islandia 2026')).not.toHaveAttribute('aria-current', 'true');
    await expect(card(page).getByRole('heading', { name: 'Costa Vasca en 3 días' })).toBeVisible();
    await expect(page.getByText('En el mapa: Costa Vasca en 3 días')).toBeAttached();
  });

  test('al pasar el ratón el mapa espera: una fila que solo se cruza no pide su imagen', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Sin ratón.');
    await mockCatalog(page, todos);
    const images: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('World_Imagery')) images.push(request.url());
    });
    await page.clock.install();
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    await page.clock.pauseAt(Date.now() + 60_000);

    await row(page, 'Dolomitas').hover();
    await page.clock.runFor(60);
    await row(page, 'Costa Vasca').hover();
    await page.clock.runFor(60);
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    await page.clock.runFor(200);
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');
    await expect.poll(() => images.length).toBe(2);
  });

  test('en móvil, deslizar las tarjetas cambia el mapa, y pulsar una fila coloca la suya', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCatalog(page, todos);
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    const carousel = page.getByTestId('home-carousel');

    await carousel.hover();
    await page.mouse.wheel(336, 0);
    await expect(map(page)).toHaveAttribute('data-slug', 'dolomitas-5-dias');
    await expect(row(page, 'Dolomitas')).toHaveAttribute('aria-current', 'true');
    await expect(card(page).getByRole('button', { name: 'Copiar y editar' })).toBeInViewport();

    await row(page, 'Costa Vasca').click();
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');
    await expect(card(page).getByRole('heading', { name: 'Costa Vasca en 3 días' })).toBeInViewport({ ratio: 1 });
    // El mapa vuelve a la vista, y la tarjeta no se mueve sola después.
    await expect(map(page)).toBeInViewport({ ratio: 0.9 });
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');
  });

  test('en móvil, deslizar con el dedo cambia el viaje', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Hace falta pantalla táctil.');
    await mockCatalog(page, todos);
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    const box = await page.getByTestId('home-carousel').boundingBox();
    if (box === null) throw new Error('sin carrusel');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: box.y + 40 }] });
    await touch('touchStart', box.x + box.width * 0.8);
    for (let step = 1; step <= 10; step++) await touch('touchMove', box.x + box.width * (0.8 - 0.06 * step));
    // Quieto antes de soltar: sin impulso, avanza una sola tarjeta por muy cargada que vaya la máquina.
    await page.waitForTimeout(200);
    await touch('touchMove', box.x + box.width * 0.2);
    await touch('touchEnd');
    await expect(map(page)).toHaveAttribute('data-slug', 'dolomitas-5-dias');
  });

  test('en móvil, el botón de la tarjeta recién deslizada responde sin esperar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCatalog(page, todos);
    await page.goto('/');
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    // En el mismo turno: desliza hasta la segunda y pulsa lo que hay bajo el dedo, antes de que se asiente.
    const pressed = await page.getByTestId('home-carousel').evaluate((carousel) => {
      const second = carousel.children[1] as HTMLElement;
      carousel.scrollTo({ left: second.offsetLeft - (carousel.clientWidth - second.offsetWidth) / 2, behavior: 'instant' });
      const { left, top, width, height } = second.querySelector('a')!.getBoundingClientRect();
      const target = document.elementFromPoint(left + width / 2, top + height / 2);
      if (target instanceof HTMLElement) target.click();
      return target?.textContent;
    });
    expect(pressed).toBe('Ver el itinerario');
    await expect(page).toHaveURL(/\/t\/dolomitas-5-dias$/);
  });

  test('con el teclado: el foco cambia el mapa, Intro pasa a la tarjeta y se abre el viaje', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    await page.getByRole('group', { name: 'Filtrar por tipo' }).getByRole('button', { name: 'Itinerarios' }).focus();
    if (await page.evaluate(() => window.innerWidth >= 768)) {
      await page.keyboard.press('Tab');
      await expect(row(page, 'Islandia 2026')).toBeFocused();
    }
    await row(page, 'Dolomitas').focus();
    await expect(map(page)).toHaveAttribute('data-slug', 'dolomitas-5-dias');

    await page.keyboard.press('Enter');
    const open = card(page).getByRole('link', { name: 'Ver el itinerario' });
    await expect(open).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/t\/dolomitas-5-dias$/);
  });

  for (const [nombre, sinRuta] of [
    ['vacío', { ...ISLANDIA, route: [] }],
    ['ausente', { ...ISLANDIA, route: undefined }],
  ] as const) {
    test(`con el recorrido ${nombre}, el mapa une las paradas`, async ({ page }) => {
      await mockCatalog(page, { journeys: [sinRuta], templates: [] });
      await page.goto('/');
      await expect(route(page)).toHaveAttribute('d', /^M[\d.,]+ L[\d.,]+ Q/);
      await expect(map(page).locator('circle')).toHaveCount(ISLANDIA.trace.length + 1);
    });
  }

  for (const registration of [false, true]) {
    test(`con el registro ${registration ? 'abierto se ofrece' : 'cerrado nada lleva a'} crear cuenta`, async ({ page }) => {
      await mockCatalog(page, todos, 200, registration);
      const providers = page.waitForResponse('**/api/v1/auth/providers');
      await page.goto('/');
      await providers;
      await expect(page.getByRole('banner').getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
      await expect(page.locator('a[href^="/registro"]')).toHaveCount(registration ? 1 : 0);
      await expect(page.locator('a[href^="/mis-viajes"]')).toHaveCount(0);
    });
  }

  test('tocar el mapa abre el viaje', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    await map(page).click({ position: { x: 30, y: 200 } });
    await expect(page).toHaveURL(/\/t\/islandia-2026$/);
  });

  test('en escritorio el mapa sigue fijo al desplazar la lista, sin hueco debajo', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 420 });
    await mockCatalog(page, todos);
    await page.goto('/');
    const before = await map(page).boundingBox();
    expect((before?.y ?? 0) + (before?.height ?? 0)).toBeGreaterThanOrEqual(420);
    await page.getByRole('link', { name: 'Créditos de las fotos' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('heading', { level: 1 })).not.toBeInViewport({ ratio: 1 });
    expect(await map(page).boundingBox()).toEqual(before);
  });

  for (const [width, height] of [[844, 390], [768, 650], [1440, 900]] as const) {
    test(`en escritorio la tarjeta no tapa la ruta a ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      // Rutas de norte a sur: llenan el alto que les dejan, que es donde la tarjeta puede taparlas.
      const tall = { trace: [[12, 44], [12.2, 46], [12.1, 48]], route: [] };
      await mockCatalog(page, { journeys: [{ ...ISLANDIA, ...tall }], templates: [{ ...TEMPLATES[0], ...tall }] });
      await page.goto('/');
      for (const title of ['Islandia 2026', 'Dolomitas']) {
        await row(page, title).click();
        await expect(card(page).getByRole('heading', { level: 2 })).toContainText(title);
        await expect
          .poll(async () => {
            const [drawn, over] = [await route(page).boundingBox(), await card(page).boundingBox()];
            return (over?.y ?? 0) - ((drawn?.y ?? 0) + (drawn?.height ?? 0));
          })
          .toBeGreaterThan(0);
      }
    });
  }

  test('si el catálogo falla, la portada ofrece reintentar', async ({ page }) => {
    await mockCatalog(page, { status: 500, title: 'Internal Server Error' }, 500);
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('No se ha podido cargar el catálogo.');
    await expect(page.getByRole('link', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(map(page)).toHaveCount(0);
  });

  test('con el catálogo vacío avisa y no hay mapa ni tarjeta', async ({ page }) => {
    await mockCatalog(page, { journeys: [], templates: [] });
    await page.goto('/');
    await expect(catalogRegion(page).getByRole('listitem')).toHaveCount(0);
    await expect(page.getByText('Todavía no hay viajes ni itinerarios publicados.')).toBeVisible();
    await expect(map(page)).toHaveCount(0);
    await expect(page.locator('article')).toHaveCount(0);
  });

  test('mientras carga el catálogo se ve el esqueleto', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.route('**/api/v1/public/catalog', async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await request.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(todos) });
    });
    await page.goto('/');
    await expect(page.getByRole('status').filter({ hasText: 'Cargando el catálogo…' })).toBeVisible();
    await expect(catalogRegion(page)).toBeVisible();
  });

  for (const dpr of [1, 2, 3]) {
    test.describe(`a densidad ${dpr}`, () => {
      test.use({ deviceScaleFactor: dpr });

      test(`las fotos se piden en miniatura y diferidas (densidad ${dpr})`, async ({ page }) => {
        const src = '/media/00000000-0000-0000-0000-000000000001/large';
        const requested: string[] = [];
        page.on('request', (request) => requested.push(new URL(request.url()).pathname));
        await mockCatalog(page, { journeys: [{ ...ISLANDIA, coverSrc: src, coverWidth: 1600, coverHeight: 900, coverFocus: null }], templates: [] });
        await page.route('**/media/**', (request) => request.fulfill(IMAGE));
        await page.goto('/');
        const img = row(page, 'Islandia 2026').locator('img');
        await row(page, 'Islandia 2026').scrollIntoViewIfNeeded();
        await expect(img).toHaveAttribute('loading', 'lazy');
        await expect.poll(() => img.evaluate((el: HTMLImageElement) => new URL(el.currentSrc || el.src).pathname)).toBe(src.replace('large', 'thumb'));
        expect(requested).not.toContain(src);
      });
    });
  }
});

test.describe('filtros del catálogo', () => {
  const todos = { journeys: [ISLANDIA], templates: TEMPLATES };

  async function titles(page: Page): Promise<string[]> {
    return catalogRegion(page).locator('li .font-serif').allTextContents();
  }

  test('«Todos» es el valor por defecto y cada filtro cambia la lista y la URL', async ({ page }) => {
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

  test('si el filtro deja fuera el viaje elegido, el mapa pasa al primero que queda', async ({ page }) => {
    await mockCatalog(page, todos);
    await page.goto('/');
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await row(page, 'Costa Vasca').click();
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');

    await group.getByRole('button', { name: 'Viajes hechos' }).click();
    await expect(map(page)).toHaveAttribute('data-slug', 'islandia-2026');
    await expect(row(page, 'Islandia 2026')).toHaveAttribute('aria-current', 'true');
    await expect(card(page).getByRole('heading', { name: 'Islandia 2026' })).toBeVisible();

    await group.getByRole('button', { name: 'Itinerarios' }).click();
    await expect(map(page)).toHaveAttribute('data-slug', 'costa-vasca');
    await expect(card(page).getByRole('heading', { name: 'Costa Vasca en 3 días' })).toBeInViewport();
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
    await expect(section.getByRole('listitem')).toHaveCount(0);
    await expect(page.locator('article')).toHaveCount(0);

    await page.unroute('**/api/v1/**');
    await mockCatalog(page, { journeys: [], templates: TEMPLATES });
    await page.goto('/?tipo=hechos');
    await expect(section.getByText('Todavía no hay viajes hechos publicados.')).toBeVisible();
  });
});

for (const [width, height] of [[360, 740], [390, 844], [667, 375], [768, 650], [1024, 768], [1440, 900]] as const) {
  test(`la portada no desborda a ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockCatalog(page, { journeys: [ISLANDIA], templates: TEMPLATES }, 200, true);
    await page.goto('/?tipo=itinerarios');
    await expect(map(page)).toBeVisible();
    const group = page.getByRole('group', { name: 'Filtrar por tipo' });
    await expect(group.getByRole('button')).toHaveCount(3);
    const overflow = await page.evaluate(() =>
      Math.max(document.documentElement.scrollWidth - window.innerWidth, ...Array.from(document.querySelectorAll('#root > div, #root > div > div'), (el) => el.scrollWidth - el.clientWidth)),
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const box = await group.boundingBox();
    expect(box && box.x + box.width <= width).toBe(true);
    if (width < 768) {
      const targets = [group.getByRole('button').first(), page.getByRole('link', { name: 'Entrar' }), card(page).getByRole('button', { name: 'Copiar y editar' }), page.getByRole('link', { name: 'Condiciones' })];
      for (const target of targets) expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  });
}
