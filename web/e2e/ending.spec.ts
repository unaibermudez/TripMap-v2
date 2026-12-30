import { expect, test, type Page } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const TOKEN = 'a'.repeat(43);
const LAST = 'keflavik-regreso';

interface Setup {
  trip?: typeof islandiaTripView;
  geometry?: typeof islandiaTripGeometry;
  registration?: boolean;
  signedIn?: boolean;
  /** Abre por el enlace secreto en vez de por el público. */
  secret?: boolean;
}

async function open(page: Page, query: string, { trip = islandiaTripView, geometry = islandiaTripGeometry, registration = false, signedIn = false, secret = false }: Setup = {}) {
  await page.route('**/photos/**', (route) => route.fulfill({ body: PIXEL, contentType: 'image/png' }));
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/providers') return route.fulfill({ json: { google: false, registration } });
    if (path === '/auth/refresh') {
      return signedIn ? route.fulfill({ json: { accessToken: 'tok', expiresIn: 900, tokenType: 'Bearer' } }) : route.fulfill({ status: 204 });
    }
    if (path === '/me') return route.fulfill({ json: { id: 'u1', email: 'ana@example.com', emailVerified: true, roles: ['USER'] } });
    if (path.endsWith('/geometry')) return route.fulfill({ json: geometry, contentType: 'application/geo+json' });
    if (path === '/public/trips/islandia-2026' || path === `/public/shared/${TOKEN}`) return route.fulfill({ json: trip });
    return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{}' });
  });
  await page.goto(`${secret ? `/s/${TOKEN}` : '/t/islandia-2026'}${query}`);
  // La atribución llega con el style del mapa: el visor ya escucha el teclado.
  await expect(page.getByRole('link', { name: /Esri/i }).first()).toBeVisible({ timeout: 30_000 });
}

/**
 * Abre con el reloj parado: el final solo avanza cuando el test lo dice. Se
 * avanza con `fastForward` y no con `runFor`, que pinta todos los fotogramas del
 * mapa y sin gráfica tarda casi lo que el plazo del test.
 */
async function openPaused(page: Page, query: string, setup?: Setup) {
  await page.clock.install();
  await open(page, query, setup);
  await page.clock.pauseAt(Date.now() + 60_000);
}

const viewer = (page: Page) => page.locator('[data-viewer]');
const closing = (page: Page) => page.getByRole('region', { name: 'Aquí termina Islandia' });
const heading = (page: Page) => page.getByRole('heading', { name: 'Aquí termina Islandia' });
/** El botón de avanzar de la última parada: el del pie del panel o el del carrusel. */
const finish = (page: Page) => page.getByRole('button', { name: 'Ver el viaje entero' }).first();

async function goToEnd(page: Page, isMobile: boolean) {
  // En móvil está a la vista sobre las tarjetas, sin abrir la hoja.
  if (isMobile) await expect(finish(page)).toBeInViewport();
  await finish(page).click();
}

test.describe('el final del viaje', () => {
  test('se dibuja el trazado y sale el cierre con la última foto y el foco en el título', async ({ page, isMobile }) => {
    await openPaused(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);

    await expect(viewer(page)).toHaveAttribute('data-ending', 'zooming');
    await expect(heading(page)).toBeFocused();
    await expect(closing(page)).toContainText(isMobile ? '30 paradas en 11 días, 6 capítulos' : '6 capítulos · 29 abr – 9 may 2026');
    await expect(closing(page).locator('figcaption')).toHaveCSS('opacity', '0');

    await page.clock.fastForward(1200);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'drawing');
    await page.clock.fastForward(3000);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'revealing');
    await page.clock.fastForward(500);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'done');

    await expect(closing(page).locator('figcaption')).toHaveText('Blue Lagoon, sábado 9 de mayo');
    await expect(closing(page).locator('figcaption')).toHaveCSS('opacity', '1');
    await expect(closing(page).getByRole('button', { name: 'Compartir el viaje' })).toBeVisible();
    // Sin sesión y con el registro cerrado no se ofrece crear.
    await expect(closing(page).getByRole('link', { name: 'Contar el tuyo' })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`\\?stop=${LAST}$`));
    await expect(page.getByRole('region', { name: 'Fin del viaje' })).toHaveCount(0);
  });

  test('una tecla salta el dibujo y la siguiente sale del final', async ({ page, isMobile }) => {
    await openPaused(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);
    await page.clock.fastForward(1200);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'drawing');
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toHaveAttribute('data-ending', 'done');
    await expect(heading(page)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(viewer(page)).not.toHaveAttribute('data-ending');
    await expect(heading(page)).toHaveCount(0);
  });

  test('con movimiento reducido sale ya terminado', async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'done');
  });

  test('elegir la última parada en el buscador sale del final', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);
    await expect(heading(page)).toBeVisible();

    if (isMobile) await page.getByRole('button', { name: /^Buscar en / }).click();
    await page.getByRole('searchbox', { name: 'Buscar una parada' }).fill('Keflav');
    // La ida y la vuelta se llaman igual: la última es la de abajo.
    await page.getByRole('button', { name: /Aeropuerto de Keflavík/ }).last().click();

    await expect(viewer(page)).not.toHaveAttribute('data-ending');
    await expect(heading(page)).toHaveCount(0);
    await expect(finish(page)).toBeAttached();
    await expect(page).toHaveURL(new RegExp(`\\?stop=${LAST}$`));
  });

  test('en la última parada, la flecha derecha lleva al final', async ({ page }) => {
    await open(page, `?stop=${LAST}`);
    await page.keyboard.press('ArrowRight');
    await expect(heading(page)).toBeVisible();
    await expect(viewer(page)).toHaveAttribute('data-ending');
  });

  test('«atrás» vuelve a la última parada y recargar no vuelve al final', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);
    await expect(heading(page)).toBeVisible();

    await page.goBack();
    await expect(viewer(page)).not.toHaveAttribute('data-ending');
    await expect(page).toHaveURL(new RegExp(`\\?stop=${LAST}$`));
    await expect(finish(page)).toBeAttached();

    await page.goForward();
    await expect(heading(page)).toBeVisible();
    await page.reload();
    await expect(finish(page)).toBeAttached({ timeout: 30_000 });
    await expect(heading(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`\\?stop=${LAST}$`));
  });

  test('«Volver a la portada» sale y «Seguir en…» ofrece la última parada', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`);
    await goToEnd(page, isMobile);
    await closing(page).getByRole('button', { name: 'Volver a la portada' }).click();
    await expect(page.getByRole('button', { name: /^Seguir en Aeropuerto/ })).toBeVisible();
    await expect(viewer(page)).not.toHaveAttribute('data-ending');
  });

  test('en un enlace secreto no se ofrece compartir', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`, { secret: true });
    await goToEnd(page, isMobile);
    await expect(heading(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compartir el viaje' })).toHaveCount(0);
    await expect(closing(page).getByRole('button', { name: 'Volver a la portada' })).toBeVisible();
  });

  test('con sesión, «Contar el tuyo» lleva a crear un viaje', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`, { signedIn: true });
    await goToEnd(page, isMobile);
    await expect(closing(page).getByRole('link', { name: 'Contar el tuyo' })).toHaveAttribute('href', '/mis-viajes?nuevo=1');
  });

  test('sin sesión y con el registro abierto, «Contar el tuyo» lleva a registrarse', async ({ page, isMobile }) => {
    await open(page, `?stop=${LAST}`, { registration: true });
    await goToEnd(page, isMobile);
    await closing(page).getByRole('link', { name: 'Contar el tuyo' }).click();
    await expect(page).toHaveURL(/\/registro$/);
  });

  test('un viaje de una parada y sin fotos termina sin dibujo ni hueco', async ({ page, isMobile }) => {
    const [first] = islandiaTripView.itinerary.chapters;
    const [stop] = first?.stops ?? [];
    if (first === undefined || stop === undefined) throw new Error('Islandia sin paradas.');
    const trip = { ...islandiaTripView, itinerary: { chapters: [{ ...first, stops: [{ ...stop, photos: [] }] }] } };
    await open(page, `?stop=${stop.slug}`, { trip, geometry: { type: 'FeatureCollection', features: [] } });
    await goToEnd(page, isMobile);
    await expect(viewer(page)).toHaveAttribute('data-ending', 'done');
    await expect(closing(page)).toContainText('1 parada en 1 día');
    await expect(closing(page)).not.toContainText('capítulo');
    await expect(closing(page).locator('figure')).toHaveCount(0);
  });
});
