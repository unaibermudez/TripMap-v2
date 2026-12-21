import { defineConfig, devices } from '@playwright/test';

const PORT = 4322;

// El e2e del visor llega en el slice 0.5. Esto deja la configuración lista:
// verifica el build de producción, no el servidor de desarrollo.
export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.output',
  // Cada test monta su propia página con la API simulada: se reparten por test,
  // no por fichero, y los shards de la CI quedan equilibrados.
  fullyParallel: true,
  // En la CI, anotaciones en el PR además de la lista; en local, solo la lista.
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Headless no tiene GPU: sin esto Chromium no crea el contexto WebGL y el
    // mapa sale en blanco sin ningún error.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
    { name: 'movil', use: { ...devices['Pixel 5'] } },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
