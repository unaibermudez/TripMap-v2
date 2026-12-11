SPA de TripMap v2: Vite, React 19, React Router, Tailwind 4 y MapLibre.

```
npm run dev        # servidor de desarrollo
npm run build      # tsc + vite build, deja web/dist
npm run preview    # sirve el build
npm run typecheck  # tsc --noEmit
npm run test       # Vitest, una pasada
npm run api:types  # regenera src/api/schema.d.ts desde ../api/openapi.json
npm run test:e2e   # Playwright contra el build, con la API simulada
```

Rutas: `/` (portada) y `/t/:slug` (visor, en su propio chunk). El visor carga
`GET /api/v1/public/trips/{slug}` y `/geometry` en el loader de la ruta
(`openapi-fetch` con los tipos de `src/api/schema.d.ts`) y `src/lib/apiTrip.ts`
adapta la respuesta: el `slug` de la parada es su `id` en el cliente y en
`?stop=`. En desarrollo, Vite hace proxy de `/api` al 8080. Los fixtures de
`src/fixtures/` solo sirven para tests y para `npm run export:islandia`.

`npm run api:types` usa `npx` con TypeScript 5 porque `openapi-typescript` 7
usa la API de compilador de TypeScript, que TypeScript 7 no trae.

El estado del visor es un store de Zustand por viaje, servido por
`TripStoreProvider`. Las fotos se sirven estáticas desde `public/photos`
hasta M5.
