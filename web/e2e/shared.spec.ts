import { test as base, expect } from '@playwright/test';
import { islandiaTripGeometry, islandiaTripView } from '../src/fixtures/islandiaApi';

const TOKEN = 'k3Zp0wQ8vN1mXa5RtYb7LcD2eFgH4jUiOsWx9VnBqMo';

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        // El 404 simulado de un enlace que no vale lo registra el navegador como error: es esperado.
        if (m.type() === 'error' && !m.location().url.includes('/api/v1/')) errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

test.describe('un viaje abierto con un enlace compartido', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/auth/**', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"status":401}' }));
    await page.route('**/api/v1/public/shared/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === `/api/v1/public/shared/${TOKEN}`) return route.fulfill({ json: { ...islandiaTripView, visibility: 'LINK', authorUsername: 'ana', authorDisplayName: 'Ana Pérez' } });
      if (pathname === `/api/v1/public/shared/${TOKEN}/geometry`) {
        return route.fulfill({ json: islandiaTripGeometry, contentType: 'application/geo+json' });
      }
      return route.fulfill({ status: 404, contentType: 'application/problem+json', body: '{"status":404,"title":"Not Found"}' });
    });
  });

  test('se ve sin cuenta, con el visor de siempre', async ({ page, isMobile }) => {
    test.skip(isMobile, 'El recorrido del visor se prueba en escritorio.');
    await page.goto(`/s/${TOKEN}`);
    await expect(page.getByRole('heading', { name: islandiaTripView.title })).toBeVisible({ timeout: 30_000 });
    // Un enlace secreto no lleva autor, ni aunque la respuesta lo trajera.
    await expect(page.getByText('Ana Pérez')).toHaveCount(0);
    await page.getByRole('button', { name: /Empezar el viaje/ }).click();
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
    // Es de solo lectura: ni «Editar» ni «Copiar y editar».
    await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copiar y editar', exact: true })).toHaveCount(0);
  });

  test('en móvil se ve sin cabecera, con la hoja del viaje de solo lectura', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'La hoja del viaje es de móvil.');
    await page.goto(`/s/${TOKEN}`);
    // Con SwiftShader, el primer contexto WebGL de una página puede bloquear el hilo principal más de
    // 10 s (también en una página en blanco): se espera como en `openTrip` de layout.spec.
    await expect(page.getByRole('heading', { level: 1, name: islandiaTripView.title })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByText('Ana Pérez')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
    await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copiar y editar', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Empezar el viaje' }).click();
    await expect(page.getByRole('navigation', { name: 'Paradas del viaje' })).toBeVisible();
    await expect(page).toHaveURL(/\?stop=/);
  });

  test('un enlace que no vale dice «Enlace no válido»', async ({ page }) => {
    await page.goto('/s/otro-token-que-no-existe');
    await expect(page.getByRole('heading', { name: 'Enlace no válido' })).toBeVisible();
    await expect(page.getByText('ha caducado o su dueño lo ha revocado')).toBeVisible();
  });
});
