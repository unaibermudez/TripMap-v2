# Rediseño Basalto 2

Maqueta aprobada por Unai el 2026-12-18: https://claude.ai/artifact/7evJpk9HceTS8zLrZmzskK
Evoluciona el tema oscuro actual. Se implementa en el hito M9 de [PLAN.md](PLAN.md).

## Tokens (`web/src/styles/global.css`, `@theme`)

| Token | Valor | Uso |
| --- | --- | --- |
| `basalt` | `#0c1215` | fondo de la app |
| `plate` | `#10171b` | superficie de campos y placas |
| `raised` / `raised-2` | `#151e23` / `#1b262c` | botón secundario, tarjetas, hover |
| `hairline` | `rgb(255 255 255 / 0.08)` | separadores |
| `line` | `rgb(255 255 255 / 0.16)` | bordes de controles |
| `title`, `ui`, `body`, `secondary`, `muted` | los de siempre | jerarquía de texto |
| `accent` | `#8ecbff` | foco y selección |
| `error` | `#ff9d94` | errores y acciones destructivas |
| `warn` | `#e8c37a` | avisos |
| `ok` | `#8fd6a4` | confirmaciones |

## Escala y radios

- Tipografía: 12, 13, 14, 15, 16, 20, 24, 32, 48 y 64 px.
- Radios: 4 px en controles (botones, campos, chips) y 8 px en tarjetas y diálogos.
- Botones: `sm` 32 px, `md` 40 px (defecto) y `lg` 48 px. Campos: 44 px, foco con anillo de acento de 3 px.

## Reglas

- Un solo botón `primary` (relleno claro) por vista.
- `secondary` para cancelar y alternativas, `ghost` para acciones menores, `danger` para borrar.
- La fuente mono solo para datos: fechas, coordenadas y contadores.
- Botones y navegación en sans, 14 px, peso 500, sin mayúsculas.
- El color de capítulo solo para datos y para el CTA «Siguiente» del visor.

## Código

`Button` y `ButtonLink` (`web/src/components/Button.tsx`) usan `buttonClasses` (`web/src/lib/buttonClass.ts`).
`inputClass`, `textareaClass` y `Field` viven en `SiteHeader.tsx` y `Field.tsx` hasta que 9.2 reorganice la cabecera.
