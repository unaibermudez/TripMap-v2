import { createHash } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// Un puerto por carpeta: varios agentes, cada uno en su copia del repo, pasan
// los e2e a la vez sin chocar. E2E_PORT lo fija a mano.
const PORT =
  Number(process.env.E2E_PORT) ||
  20_000 + (createHash('sha1').update(process.cwd()).digest().readUInt16BE(0) % 10_000);

// Headless pinta WebGL por software salvo que se le pida la gráfica. En Windows
// se le pide: el visor va unas tres veces más rápido (medido el 2026-12-29). La
// CI no tiene gráfica. E2E_GPU=0 la quita, para acercarse a la CI.
const useGpu = process.platform === 'win32' && !process.env.CI && process.env.E2E_GPU !== '0';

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
    // Sin gráfica y sin SwiftShader, Chromium no crea el contexto WebGL y el
    // mapa sale en blanco sin ningún error.
    launchOptions: {
      args: useGpu
        ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
        : ['--enable-unsafe-swiftshader'],
    },
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
    { name: 'movil', use: { ...devices['Pixel 5'] } },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
