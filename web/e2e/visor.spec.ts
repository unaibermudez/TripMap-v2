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

/** Abre la parada sin esperar al mapa: aquí solo importa el DOM de las placas. */
async function openStop(page: Page, stop = 'thingvellir'): Promise<void> {
  await page.goto(`/t/islandia-2026?stop=${stop}`);
  await expect(page.getByRole('complementary', { name: 'Detalle de la parada' })).toBeVisible();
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
  test('«Siguiente» lleva el color del capítulo, nombra el destino y contrasta (AA)', async ({ page }) => {
    await openStop(page);
    const next = page.getByRole('button', { name: /^Siguiente parada: Gullfoss$/ });
    await expect(next).toBeVisible();
    await expect(next).toContainText('Gullfoss');
    await expect(next).toHaveCSS('border-top-left-radius', '4px');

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
    const overview = page.getByRole('button', { name: 'Todo el viaje' });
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

  for (const width of [360, 390]) {
    test(`a ${width} px las placas y la hoja caben sin desbordar`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'movil', 'Medidas de móvil.');
      await page.setViewportSize({ width, height: 780 });
      await openStop(page, 'seljalandsfoss');

      const overflow = await page.evaluate(() => {
        const bad: string[] = [];
        for (const element of document.querySelectorAll('header, aside, section, button, h1, h2')) {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || getComputedStyle(element).visibility === 'hidden') continue;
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
