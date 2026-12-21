---
paths:
  - "web/**"
  - "contract-fixtures/**"
---

# Reglas de la web (vienen de la v1)

Existe **un único estado central** en el visor (Zustand, un store por viaje
en un contexto). El mapa, la timeline y el panel leen de él y escriben en él;
**nunca se comunican entre sí directamente ni se sincronizan con efectos
cruzados**. Si te encuentras escribiendo un `useEffect` que sincroniza dos
componentes, para: la respuesta está en el store.

- TypeScript estricto. **Prohibido `any`.** `noUncheckedIndexedAccess`
  activado: trátalo, no lo silencies con `!`.
- Toda la lógica pura vive en `src/lib`, se testea sin DOM y tiene tests con
  Vitest, junto al fichero que prueban (`route.ts` → `route.test.ts`).
- Los componentes React **solo** renderizan y disparan acciones del store.
- La ruta no se dibuja a mano: spline por tramo, arco de gran círculo para
  avión, tren y barco, y carretera real cuando existe. Los extremos se fuerzan
  a la coordenada exacta de la parada.
- Marcadores como GeoJSON source; **nunca** `maplibregl.Marker` de DOM.
- La timeline usa escala uniforme por índice, no proporcional al tiempo.
- `?stop=<id>` en la URL, con el id y nunca el índice.
