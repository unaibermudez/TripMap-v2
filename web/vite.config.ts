/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // En desarrollo la API corre aparte (./mvnw spring-boot:test-run en pi/).
    proxy: {
      '/api': 'http://localhost:8080',
      // Acceso con Google: el arranque del flujo y la vuelta de Google los sirve la API.
      '/oauth2': 'http://localhost:8080',
      '/login/oauth2': 'http://localhost:8080',
    },
  },
  // Los tests que necesiten DOM lo piden por fichero con `// @vitest-environment jsdom`.
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/api/schema.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
