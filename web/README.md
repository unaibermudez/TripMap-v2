SPA de TripMap v2: Vite, React 19, React Router, Tailwind 4 y MapLibre.

```
npm run dev        # servidor de desarrollo
npm run build      # tsc + vite build, deja web/dist
npm run preview    # sirve el build
npm run typecheck  # tsc --noEmit
npm run test       # Vitest, una pasada
npm run test:e2e   # Playwright (los tests llegan en el slice 0.5)
```

Rutas: `/` (portada) y `/t/:slug` (visor, en su propio chunk). Hasta el slice
0.5 el visor lee `src/fixtures/islandia.ts` en vez de la API.

El estado del visor es un store de Zustand por viaje, servido por
`TripStoreProvider`. Las fotos se sirven estáticas desde `public/photos`
hasta M5.
