import { test, expect, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

/** «Compartir» el viaje y la parada desde el visor: solo en viajes públicos. */

const TOKEN = 'k3Zp0wQ8vN1mXa5RtYb7LcD2eFgH4jUiOsWx9VnBqMo';
const itinerary = { chapters: islandiaTripView.itinerary.chapters };

async function mockApi(page: Page, owned?: 'PUBLIC' | 'PRIVATE', kind = islandiaTripView.kind): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') {
      return owned === undefined
        ? route.fulfill({ status: 204 })
        : route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration: true } });
    if (path === '/public/trips/islandia-2026') return route.fulfill({ json: { ...islandiaTripView, kind } });
    if (path === `/public/shared/${TOKEN}`) return route.fulfill({ json: { ...islandiaTripView, visibility: 'LINK' } });
    if (path === '/trips/t1') return route.fulfill({ json: { ...islandiaTripView, visibility: owned } });
    if (path === '/trips/t1/itinerary') return route.fulfill({ json: itinerary });
    if (path.endsWith('/geometry')) return route.fulfill({ json: islandiaTripGeometry });
    return route.fulfill({ status: 404, json: { status: 404 } });
  });
}

/** El diálogo del sistema y el portapapeles, simulados; apuntan lo que reciben. */
async function fakeSharing(page: Page, share: 'ok' | 'cancel' | 'none', copy: 'ok' | 'fail' = 'ok'): Promise<void> {
  await page.addInitScript(
    ([share, copy]) => {
      const log = { shared: [] as unknown[], copied: [] as string[] };
      Object.assign(window, { sharing: log });
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value:
          share === 'none'
            ? undefined
            : (data: unknown) => {
                log.shared.push(data);
                return share === 'ok' ? Promise.resolve() : Promise.reject(new DOMException('Cancelado', 'AbortError'));
              },
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            log.copied.push(text);
            return copy === 'ok' ? Promise.resolve() : Promise.reject(new DOMException('No', 'NotAllowedError'));
          },
        },
      });
    },
    [share, copy] as const,
  );
}

const sharing = (page: Page) =>
  page.evaluate(() => (window as unknown as { sharing: { shared: { title: string; url: string }[]; copied: string[] } }).sharing);
const shareStop = (page: Page) => page.getByRole('button', { name: 'Compartir Gullfoss' });
const shareTrip = (page: Page) => page.getByRole('button', { name: 'Compartir el viaje' });
const directions = (page: Page) => page.getByRole('link', { name: / en Google Maps \(en otra pestaña\)$/ });
const copied = (page: Page) => page.getByRole('status').filter({ hasText: 'Enlace copiado' });
const start = (page: Page) => page.getByRole('button', { name: 'Empezar el viaje' });
const linkFor = (page: Page, query = '') => `${new URL(page.url()).origin}/t/islandia-2026${query}`;

/** La parada con su relato a la vista: en móvil, la hoja abierta desde la tarjeta. */
async function openStop(page: Page, url: string, isMobile: boolean): Promise<void> {
  await page.goto(url);
  if (isMobile) await page.locator('[aria-current="true"]').first().click({ timeout: 30_000 });
  await expect(directions(page)).toBeVisible({ timeout: 30_000 });
}

test('comparte la parada abierta con el diálogo del sistema y un enlace limpio', async ({ page, isMobile }) => {
  await mockApi(page);
  await fakeSharing(page, 'ok');
  await openStop(page, '/t/islandia-2026?utm=x&stop=gullfoss', isMobile);
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  await shareStop(page).click();

  expect((await sharing(page)).shared).toEqual([{ title: `Gullfoss · ${islandiaTripView.title}`, url: linkFor(page, '?stop=gullfoss') }]);
  expect((await sharing(page)).copied).toEqual([]);
  await expect(copied(page)).toHaveCount(0);
  const button = await shareStop(page).boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(48);
  expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});

test('cancelar el diálogo no copia ni avisa', async ({ page, isMobile }) => {
  await mockApi(page);
  await fakeSharing(page, 'cancel');
  await openStop(page, '/t/islandia-2026?stop=gullfoss', isMobile);
  await shareStop(page).click();

  await expect.poll(async () => (await sharing(page)).shared.length).toBe(1);
  expect((await sharing(page)).copied).toEqual([]);
  await expect(copied(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Copia este enlace' })).toHaveCount(0);
});

test('sin diálogo del sistema copia el enlace del viaje y lo dice', async ({ page, isMobile }) => {
  await mockApi(page);
  await fakeSharing(page, 'none');
  await page.goto('/t/islandia-2026?utm=x');
  await expect(start(page)).toBeVisible({ timeout: 30_000 });
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  const box = await shareTrip(page).boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(48);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  await shareTrip(page).click();

  await expect(copied(page)).toBeVisible();
  expect((await sharing(page)).copied).toEqual([linkFor(page)]);
  await expect(copied(page)).toHaveCount(0, { timeout: 10_000 });
});

test('si no se puede copiar, enseña el enlace para copiarlo a mano', async ({ page, isMobile }) => {
  await mockApi(page);
  await fakeSharing(page, 'none', 'fail');
  await openStop(page, '/t/islandia-2026?stop=gullfoss', isMobile);
  await shareStop(page).click();

  const field = page.getByRole('textbox', { name: 'Copia este enlace' });
  await expect(field).toHaveValue(linkFor(page, '?stop=gullfoss'));
  await expect(field).toBeFocused();
  // Las flechas son del campo y Esc cierra el aviso: la parada no cambia.
  await field.press('ArrowRight');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(page).toHaveURL(/\?stop=gullfoss$/);
});

test('el enlace a mano se cierra al cambiar de parada', async ({ page, isMobile }) => {
  await mockApi(page);
  await fakeSharing(page, 'none', 'fail');
  await openStop(page, '/t/islandia-2026?stop=gullfoss', isMobile);
  await shareStop(page).click();
  const field = page.getByRole('textbox', { name: 'Copia este enlace' });
  await expect(field).toBeVisible();

  await page.getByRole('button', { name: /^Siguiente parada: / }).click();
  await expect(field).toHaveCount(0);
});

test('en una plantilla pública también se comparte', async ({ page, isMobile }) => {
  await mockApi(page, undefined, 'TEMPLATE');
  await fakeSharing(page, 'none');
  await page.goto('/t/islandia-2026');
  await expect(start(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Copiar y editar' })).toBeVisible();
  await shareTrip(page).click();
  await expect(copied(page)).toBeVisible();
  expect((await sharing(page)).copied).toEqual([linkFor(page)]);
  await openStop(page, '/t/islandia-2026?stop=gullfoss', isMobile);
  await expect(shareStop(page)).toBeVisible();
});

test('en un enlace secreto no se puede compartir', async ({ page, isMobile }) => {
  await mockApi(page);
  await page.goto(`/s/${TOKEN}`);
  await expect(start(page)).toBeVisible({ timeout: 30_000 });
  await expect(shareTrip(page)).toHaveCount(0);
  await openStop(page, `/s/${TOKEN}?stop=gullfoss`, isMobile);
  await expect(page.getByRole('button', { name: /^Compartir/ })).toHaveCount(0);
});

for (const [visibility, buttons] of [['PRIVATE', 0], ['PUBLIC', 1]] as const) {
  test(`el dueño de un viaje ${visibility === 'PUBLIC' ? 'público sí' : 'privado no'} puede compartirlo`, async ({ page, isMobile }) => {
    await mockApi(page, visibility);
    await page.goto('/mis-viajes/t1/ver');
    await expect(start(page)).toBeVisible({ timeout: 30_000 });
    await expect(shareTrip(page)).toHaveCount(buttons);
    await openStop(page, '/mis-viajes/t1/ver?stop=gullfoss', isMobile);
    await expect(shareStop(page)).toHaveCount(buttons);
  });
}
