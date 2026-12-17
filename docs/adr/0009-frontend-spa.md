# 0009. Frontend: SPA con Vite y React Router, sin Astro

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

La v2 tiene cuentas, editor, catálogo y compartición, y casi todas sus páginas
dependen de datos o de la sesión. La v1 era un sitio estático con una sola isla
de React, el visor, que se copia tal cual. La web se sirve desde el mismo origen
que la API, detrás de Caddy.

## Decisión

- SPA con Vite 8, React 19 y React Router 8, con Tailwind 4 por su plugin de
  Vite. Las rutas están en un `createBrowserRouter` (`web/src/main.tsx`).
- El jar la sirve. `platform` lee `tripmap.web.dist` o, si no está, el
  `classpath:/static/` que el `Dockerfile` llena; las rutas que no son ficheros
  devuelven el `index.html` para que el router decida.
- Spring pone el `<title>` y las etiquetas `og:*` en el `index.html` de
  `/t/{slug}` y `/s/{token}` (`trips.TripPages`). La vista de `/s/{token}` añade
  `noindex` y `Referrer-Policy: no-referrer`, para que el token no salga hacia
  otros sitios.
- Cada página pesada va en su propio chunk con `lazy`: el visor, la vista de
  `/s/{token}`, el editor y la vista del dueño. MapLibre va dentro de esos
  chunks, así que la portada no lo descarga.
- Mismo origen en producción, sin CORS. En desarrollo, Vite hace de proxy de
  `/api`, `/oauth2` y `/login/oauth2` hacia el 8080.

## Alternativas descartadas

- **Astro**, con el que se empezó. Sus islas aportan cuando hay mucho HTML
  estático y pocas partes interactivas. Aquí todas las páginas dependen de datos
  o de sesión, y la única isla que había ya era una app de React.

## Consecuencias

- No hay renderizado en servidor. Lo que leen los buscadores y los rastreadores
  de enlaces (título y OG) lo pone Spring; el resto lo pinta el navegador.
- Una sola herramienta de build y de tests (Vitest) para toda la web.
- Desviación: `docs/PLAN.md` §2 dice que MapLibre va solo en el visor. En el
  código va también en el editor (`TripEditorPage`) y en la vista del dueño
  (`OwnerTripPage`), en sus propios chunks. Sigue sin estar en la portada.
