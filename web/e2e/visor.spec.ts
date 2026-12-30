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
    // Es una píldora.
    await expect(next).not.toHaveCSS('border-top-left-radius', '0px');

    const background = await next.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(await contrastOf(next)).toBeGreaterThanOrEqual(4.5);

    // Es la única acción con color de capítulo: «Anterior» no lo lleva.
    const previous = page.getByRole('button', { name: /^Anterior: / }).first();
    await expect(previous).not.toHaveCSS('background-color', background);

    await next.click();
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
  });

  test('el panel va pegado al borde izquierdo, sin radio', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'El panel es de escritorio.');
    await openStop(page);
    const panel = page.getByRole('complementary', { name: 'Detalle de la parada' });
    await expect(panel).toHaveCSS('border-top-left-radius', '0px');
    await expect(panel).toHaveCSS('border-right-width', '1px');
    expect((await panel.boundingBox())?.x).toBe(0);
  });

  test('los controles del mapa tienen nombre accesible y miden al menos 36 px', async ({ page }, testInfo) => {
    await openStop(page);
    const desktop = testInfo.project.name === 'escritorio';
    if (!desktop) {
      // En móvil solo queda el de capas; la vista general es el chip «Viaje».
      const round = page.getByRole('button', { name: /^Cambiar a / });
      await expect(page.locator('[data-map-controls]').getByRole('button')).toHaveCount(1);
      const box = await round.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(36);
      const trip = page.getByRole('navigation', { name: 'Días del viaje' }).getByRole('button', { name: 'Viaje' });
      await expect(trip).toHaveAttribute('aria-pressed', 'false');
      await trip.click();
      await expect(trip).toHaveAttribute('aria-pressed', 'true');
      return;
    }
    const focus = page.getByRole('button', { name: 'Centrar en la parada actual' });
    const overview = page.getByRole('button', { name: 'Vista general' });
    const basemap = page.getByRole('group', { name: 'Tipo de mapa' }).getByRole('button');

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

  test('«Vista general» está una sola vez, en los controles del mapa', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'En móvil no hay botón: es el chip «Viaje».');
    await openStop(page);
    // La de móvil está oculta y no cuenta como rol.
    await expect(page.getByRole('button', { name: 'Vista general' })).toHaveCount(1);
    await expect(page.getByRole('group', { name: 'Encuadre del mapa' }).getByRole('button', { name: 'Vista general' })).toBeVisible();
  });

  test('los días, la cuenta, los controles y el panel no se solapan de 768 a 1920 px', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Lo que flota en escritorio.');
    for (const width of [768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 650 });
      await openStop(page);
      const boxes = [];
      for (const locator of [
        page.getByRole('complementary', { name: 'Detalle de la parada' }),
        page.getByRole('navigation', { name: 'Días del viaje' }),
        page.getByRole('link', { name: 'Entrar' }),
        page.getByRole('group', { name: 'Encuadre del mapa' }).locator('..'),
      ]) {
        const box = await locator.boundingBox();
        if (box === null) throw new Error('faltan placas');
        expect(box.x + box.width, `dentro de la ventana a ${width}`).toBeLessThanOrEqual(width);
        expect(box.y + box.height, `dentro de la ventana a ${width}`).toBeLessThanOrEqual(650);
        boxes.push(box);
      }
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
          expect(apart, `placas solapadas a ${width}`).toBe(true);
        }
      }
    }
  });

  test('los botones del pie dicen su flecha y las flechas mueven de parada', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Con teclado y ratón.');
    await openStop(page);
    await expect(page.getByRole('button', { name: /^Anterior: / })).toHaveAttribute('title', /\(←\)$/);
    await expect(page.getByRole('button', { name: /^Siguiente parada: / })).toHaveAttribute('title', /\(→\)$/);

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/\?stop=gullfoss$/);
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/\?stop=thingvellir$/);
  });

  test('las miniaturas del panel miden 44×30 con ratón, son botones y muestran el foco', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'escritorio', 'Con ratón y teclado.');
    await openStop(page);
    const thumbs = page.getByRole('complementary', { name: 'Detalle de la parada' }).getByRole('button', { name: /^Ver foto \d+/ });
    expect(await thumbs.count()).toBeGreaterThan(1);
    const box = await thumbs.first().boundingBox();
    expect([box?.width, box?.height]).toEqual([44, 30]);
    await expect(thumbs.first()).toHaveAttribute('aria-current', 'true');
    await expect(thumbs.first()).toHaveCSS('outline-color', 'rgb(165, 208, 245)');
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
