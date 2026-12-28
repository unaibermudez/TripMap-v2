import { test as base, expect, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** Solo existe Islandia; el resto de slugs responde 404 como el servidor. */
const test = base.extend<{ mockApi: undefined }>({
  mockApi: [
    async ({ page }, use) => {
      await page.route('**/api/v1/public/trips/**', async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/v1/public/trips/islandia-2026') {
          await route.fulfill({ json: islandiaTripView });
        } else if (pathname === '/api/v1/public/trips/islandia-2026/geometry') {
          await route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' });
        } else {
          await route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
        }
      });
      await use(undefined);
    },
    { auto: true },
  ],
});

/** En móvil, abre la hoja tocando la tarjeta activa. */
async function openSheet(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Paradas del viaje' }).getByRole('button', { name: /^Abrir el relato de / }).click();
}

/** Abre la parada sin esperar al mapa: aquí solo importa el DOM de las placas. */
async function openStop(page: Page, stop = 'thingvellir'): Promise<void> {
  await page.goto(`/t/islandia-2026?stop=${stop}`);
  const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
  await expect(panel.or(page.getByRole('navigation', { name: 'Paradas del viaje' }))).toBeVisible({ timeout: 30_000 });
}

/** Contraste WCAG entre el fondo y el color de texto calculados de un elemento. */
async function contrastOf(button: ReturnType<Page['getByRole']>): Promise<number> {
  return button.evaluate((element) => {
    const channels = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (css: string) => {
      const [r = 0, g = 0, b = 0] = channels(css).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(element);
    const [a, b] = [luminance(style.backgroundColor), luminance(style.color)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test.describe('visor de Basalto 2', () => {
  test('«Siguiente» lleva el color del capítulo, nombra el destino y contrasta (AA)', async ({ page, isMobile }) => {
    await openStop(page);
    if (isMobile) await openSheet(page);
    const next = page.getByRole('button', { name: /^Siguiente parada: Gullfoss$/ });
    await expect(next).toBeVisible();
    await expect(next).toContainText('Gullfoss');
    // En móvil es una píldora.
    if (!isMobile) await expect(next).toHaveCSS('border-top-left-radius', '4px');

    const background = await next.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(await contrastOf(next)).toBeGreaterThanOrEqual(4.5);

    // Es la única acción con color de capítulo: «Anterior» no lo lleva.
    const previous = page.getByRole('button', { name: /^Anterior: / }).first();
    await expect(previous).not.toHaveCSS('background-color', background);

    await next.click();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
  });

  test('la tarjeta es una placa de radio 8 con borde de línea', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'La tarjeta flotante es de escritorio.');
    await openStop(page);
    const card = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await expect(card).toHaveCSS('border-top-left-radius', '8px');
    await expect(card).toHaveCSS('border-top-color', 'rgba(255, 255, 255, 0.16)');
  });

  test('los controles del mapa tienen nombre accesible y miden al menos 36 px', async ({ page }, testInfo) => {
    await openStop(page);
    const desktop = testInfo.project.name === 'escritorio';
    const focus = page.getByRole('button', { name: 'Centrar en la parada actual' });
    const overview = page.getByRole('button', { name: 'Vista general' });
    const basemap = desktop
      ? page.getByRole('group', { name: 'Tipo de mapa' }).getByRole('button')
      : page.getByRole('button', { name: /^Cambiar a / });

    for (const control of [focus.last(), overview.last(), basemap.first()]) {
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(36);
    }
    await expect(focus.last()).toHaveAttribute('aria-pressed', 'true');
    await overview.last().click();
    await expect(overview.last()).toHaveAttribute('aria-pressed', 'true');
    await expect(focus.last()).toHaveAttribute('aria-pressed', 'false');
  });

  test('«Vista general» está una sola vez, dentro de la placa del título', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'En móvil va en la columna de iconos.');
    await openStop(page);
    const overview = page.getByRole('button', { name: 'Vista general' });
    // La de móvil está oculta y no cuenta como rol.
    await expect(overview).toHaveCount(1);
    const visible = overview;
    await expect(page.getByRole('banner').filter({ has: page.getByRole('heading', { level: 1 }) }).getByRole('button', { name: 'Vista general' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Encuadre del mapa' }).getByRole('button', { name: 'Vista general' })).toHaveCount(0);

    await visible.click();
    await expect(visible).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Centrar en la parada actual' }).last()).toHaveAttribute('aria-pressed', 'false');
  });

  test('el raíl mide 92 px en escritorio y no se solapa con la tarjeta ni con los controles', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'El raíl flotante es de escritorio.');
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await openStop(page);
      const rail = await page.getByRole('region', { name: 'Línea de tiempo del viaje' }).boundingBox();
      const card = await page.getByRole('complementary', { name: 'Detalle de la parada' }).boundingBox();
      const controls = await page.getByRole('group', { name: 'Encuadre del mapa' }).boundingBox();
      expect(rail?.height, `raíl a ${width}`).toBeCloseTo(92, 0);
      if (rail === null || card === null || controls === null) throw new Error('faltan placas');
      expect(rail.x + rail.width, `raíl contra tarjeta a ${width}`).toBeLessThanOrEqual(card.x);
      expect(controls.y + controls.height, `controles sobre el raíl a ${width}`).toBeLessThan(rail.y);
    }
  });

  test('el pie «← → para moverte» está junto a «Anterior» y las flechas mueven de parada', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Con teclado y ratón.');
    await openStop(page);
    const hint = page.getByText('para moverte');
    await expect(hint).toBeVisible();
    const back = await page.getByRole('button', { name: /^Anterior: / }).boundingBox();
    const box = await hint.boundingBox();
    expect(Math.abs((back?.y ?? 0) - (box?.y ?? 99))).toBeLessThan(30);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
  });

  test('en táctil o móvil no hay pie de teclado', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'movil', 'Pixel 5 es táctil.');
    await openStop(page);
    await openSheet(page);
    await expect(page.getByText('para moverte')).toBeHidden();
  });

  test('las miniaturas de la tarjeta miden 44×30 con ratón, son botones y muestran el foco', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Con ratón y teclado.');
    await openStop(page);
    const thumbs = page.getByRole('complementary', { name: 'Detalle de la parada' }).getByRole('button', { name: /^Ver foto \d+/ });
    expect(await thumbs.count()).toBeGreaterThan(1);
    const box = await thumbs.first().boundingBox();
    expect([box?.width, box?.height]).toEqual([44, 30]);
    await expect(thumbs.first()).toHaveAttribute('aria-current', 'true');
    await expect(thumbs.first()).toHaveCSS('outline-color', 'rgb(142, 203, 255)');
    await thumbs.nth(1).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(thumbs.nth(1)).toBeFocused();
    expect(await thumbs.nth(1).evaluate((el) => getComputedStyle(el, '::after').boxShadow)).not.toBe('none');
  });

  for (const width of [360, 390]) {
    test(`a ${width} px las placas y la hoja caben sin desbordar`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'movil', 'Medidas de móvil.');
      await page.setViewportSize({ width, height: 780 });
      await openStop(page, 'seljalandsfoss');
      await openSheet(page);

      const overflow = await page.evaluate(() => {
        const bad: string[] = [];
        for (const element of document.querySelectorAll('header, aside, section, button, h1, h2')) {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || getComputedStyle(element).visibility === 'hidden') continue;
          // La fila de días se desliza en horizontal a propósito.
          if (element.closest('nav[aria-label="Días del viaje"]') !== null) continue;
          if (box.left < -1 || box.right > window.innerWidth + 1) {
            bad.push(`${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.slice(0, 20)}`);
          }
        }
        return { bad, scroll: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(overflow.bad).toEqual([]);
      expect(overflow.scroll).toBeLessThanOrEqual(0);

      const next = page.getByRole('button', { name: /^Siguiente parada: / });
      await expect(next).toBeVisible();
      expect(await contrastOf(next)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
