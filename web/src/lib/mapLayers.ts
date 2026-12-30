import type { MapLibreMap } from 'maplibre-gl';
import { LABEL_FONT_STACK, type MapPalette, type StyleSpec } from '@/lib/basemap';
import { darkenForContrast } from '@/lib/color';

/** `maplibre-gl` no reexporta los tipos del style-spec, así que se sacan de las firmas. */
export type LayerSpec = StyleSpec['layers'][number];
export type Filter = NonNullable<Parameters<MapLibreMap['setFilter']>[1]>;
type CirclePaint = NonNullable<Extract<LayerSpec, { type: 'circle' }>['paint']>;
type ColorValue = NonNullable<CirclePaint['circle-color']>;

export const SOURCE_LEGS = 'trip-legs';
export const SOURCE_STOPS = 'trip-stops';

const byIndex = (operator: '<' | '>' | '>=' | '==' | '!=', index: number): Filter => [
  operator,
  ['get', 'index'],
  index,
];

/** Ningún feature tiene índice negativo: el filtro que no deja pasar nada. */
const NONE = -1;

/**
 * Los features llevan el color del capítulo tal cual; la paleta decide con qué
 * color se pinta en este fondo. Como los capítulos son pocos, se traduce con un
 * `match` en vez de guardar en los datos un color por basemap.
 */
function chapterColor(palette: MapPalette, chapterColors: readonly string[]): ColorValue {
  const pairs = [...new Set(chapterColors)].flatMap((color) => [color, palette.chapterColor(color)]);
  const [label, output, ...rest] = pairs;
  if (label === undefined || output === undefined) return ['get', 'color'];
  return ['match', ['get', 'color'], label, output, ...rest, ['get', 'color']];
}

export const SOURCE_MINIMAP = 'minimap-stop';

/**
 * Zoom del minimapa de la galería. En Galeria, a 240×150, la punta norte de
 * Þingvallavatn roza el halo de Þingvellir y el minimapa abarca unos 40 km:
 * unos 170 m por píxel, que con las teselas de 512 px de MapLibre a 64° N es
 * el zoom 7,6.
 * Fijo: el minimapa sitúa la parada, no la encuadra con sus vecinas.
 */
export const MINIMAP_ZOOM = 7.6;

/**
 * Las dos capas del minimapa: el halo y el punto de la parada, como en
 * Galeria (13 y 6 px de radio). Una sola parada, así que el color del
 * capítulo va ya resuelto para este fondo, sin `match`.
 */
export function minimapLayers(palette: MapPalette, chapterHex: string): LayerSpec[] {
  const color = palette.chapterColor(chapterHex);
  return [
    {
      id: 'minimap-halo',
      type: 'circle',
      source: SOURCE_MINIMAP,
      paint: {
        'circle-radius': 13,
        'circle-opacity': 0,
        'circle-stroke-color': color,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.8,
      },
    },
    {
      id: 'minimap-stop',
      type: 'circle',
      source: SOURCE_MINIMAP,
      paint: {
        'circle-radius': 6,
        'circle-color': color,
        'circle-stroke-color': palette.stopStroke,
        'circle-stroke-width': 2,
      },
    },
  ];
}

/**
 * El viaje: la ruta en el color de cada capítulo (seguida hasta la parada actual
 * y en puntos después) y las paradas numeradas. Ninguna capa tiene listeners: el toque y el ratón los resuelve
 * `tappedStop`.
 */
export const LAYER = {
  pendingCasing: 'trip-pending-casing',
  pending: 'trip-pending',
  casing: 'trip-casing',
  legs: 'trip-legs',
  dots: 'trip-dots',
  name: 'trip-name',
  numbers: 'trip-numbers',
  current: 'trip-current',
} as const;

/**
 * La ruta que queda por recorrer, en puntos: un trazo de longitud cero con los
 * cabos redondos. `line-dasharray` va en anchos de línea, así que el paso se
 * divide entre el ancho: así los puntos de la línea y los de su borde coinciden.
 */
const CASING_WIDTH = 7.5;
const LEG_WIDTH = 4;
const PENDING_CASING_WIDTH = 7;
const PENDING_WIDTH = 4.5;
const DOT_STEP = 10;

/** Los números van en blanco: el relleno se oscurece hasta que pasen AA. */
export const BADGE_TEXT = '#FFFFFF';
export const ACTIVE_BADGE_FILL = '#121110';

export const badgeFill = (chapterHex: string): string => darkenForContrast(chapterHex, BADGE_TEXT, 4.5);

/** Densidad a la que se dibujan los círculos: nítidos en cualquier móvil. */
const BADGE_RATIO = 3;
const BADGE = { diameter: 24, border: 2 };
const ACTIVE_BADGE = { diameter: 36, border: 3 };
const DOT_RADIUS = 4.5;
/** En la vista general y la portada el punto es lo único que hay. */
const SUMMARY_DOT_RADIUS = 6;

const badgeId = (chapterHex: string): string => `trip-badge-${chapterHex}`;
const ACTIVE_BADGE_ID = 'trip-badge-active';

export interface BadgeImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Un círculo relleno con borde blanco, como píxeles RGBA para `map.addImage`. */
export function circleImage(fill: string, { diameter, border }: { diameter: number; border: number }): BadgeImage {
  const size = diameter * BADGE_RATIO;
  const radius = size / 2;
  const inner = radius - border * BADGE_RATIO;
  const rgb = [1, 3, 5].map((start) => parseInt(fill.slice(start, start + 2), 16));
  const data = new Uint8Array(size * size * 4);
  const clamp = (value: number) => Math.min(1, Math.max(0, value));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - radius, y + 0.5 - radius);
      // Un píxel de transición en cada canto para que no salga dentado.
      const inside = clamp(inner - distance + 0.5);
      const offset = (y * size + x) * 4;
      rgb.forEach((channel, i) => {
        data[offset + i] = Math.round(channel * inside + 255 * (1 - inside));
      });
      data[offset + 3] = Math.round(255 * clamp(radius - distance + 0.5));
    }
  }
  return { width: size, height: size, data };
}

/** Las imágenes que piden las capas del viaje, con el `pixelRatio` con el que se registran. */
export function badgeImages(chapterColors: readonly string[]): { id: string; image: BadgeImage; pixelRatio: number }[] {
  return [
    { id: ACTIVE_BADGE_ID, image: circleImage(ACTIVE_BADGE_FILL, ACTIVE_BADGE), pixelRatio: BADGE_RATIO },
    ...[...new Set(chapterColors)].map((color) => ({
      id: badgeId(color),
      image: circleImage(badgeFill(color), BADGE),
      pixelRatio: BADGE_RATIO,
    })),
  ];
}

/**
 * El tramo `index` llega a la parada `index + 1`: con la actual en `currentIndex`,
 * se han recorrido los anteriores a ella. En la vista general y la portada, todos.
 */
const traveledLegs = (currentIndex: number, summary: boolean): Filter =>
  summary ? byIndex('>', NONE) : byIndex('<', currentIndex);
const pendingLegs = (currentIndex: number, summary: boolean): Filter =>
  summary ? byIndex('<', NONE) : byIndex('>=', currentIndex);

/**
 * El trazado del final del viaje con `drawn` tramos ya enteros: lo que falta no
 * se enseña, y solo salen los puntos de las paradas alcanzadas.
 */
export function drawnFilters(drawn: number): Record<string, Filter> {
  return {
    [LAYER.pendingCasing]: byIndex('<', NONE),
    [LAYER.pending]: byIndex('<', NONE),
    [LAYER.casing]: byIndex('<', drawn),
    [LAYER.legs]: byIndex('<', drawn),
    [LAYER.dots]: byIndex('<', drawn + 1),
  };
}

/** El tramo que se va dibujando mientras se viaja a una parada: su source y sus capas. */
export const SOURCE_ARRIVING = 'arriving-leg';

/** Las capas del tramo que se dibuja, con el mismo trazo que lo recorrido. */
export function arrivingLayers(palette: MapPalette, chapterColors: readonly string[]): LayerSpec[] {
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  return [
    { id: 'arriving-casing', type: 'line', source: SOURCE_ARRIVING, layout, paint: { 'line-color': palette.casing, 'line-width': CASING_WIDTH } },
    {
      id: 'arriving-line',
      type: 'line',
      source: SOURCE_ARRIVING,
      layout,
      paint: { 'line-color': chapterColor(palette, chapterColors), 'line-width': LEG_WIDTH },
    },
  ];
}

/**
 * Lo que cambia con la parada actual o al pasar a la vista general o la portada
 * (`summary`), donde solo quedan los puntos; con `numbered` (escritorio) la
 * vista general numera además todas las paradas que caben. De camino a la actual
 * (`travel`) todavía no lleva su marcador grande, y si se va hacia delante
 * (`drawing`) su tramo lo dibuja `arrivingLayers` sobre los puntos.
 */
export function tripState(
  currentIndex: number,
  summary: boolean,
  numbered = false,
  travel: { travelling: boolean; drawing: boolean } = { travelling: false, drawing: false },
) {
  const travelling = travel.travelling && !summary;
  const current: Filter = byIndex('==', summary || travelling ? NONE : currentIndex);
  const others: Filter = travelling
    ? byIndex('>', NONE)
    : !summary
      ? byIndex('!=', currentIndex)
      : numbered
        ? byIndex('>', NONE)
        : byIndex('<', NONE);
  const reached = travelling && travel.drawing ? currentIndex - 1 : currentIndex;
  return {
    filters: {
      [LAYER.pendingCasing]: pendingLegs(reached, summary),
      [LAYER.pending]: pendingLegs(reached, summary),
      [LAYER.casing]: traveledLegs(reached, summary),
      [LAYER.legs]: traveledLegs(reached, summary),
      [LAYER.name]: current,
      [LAYER.numbers]: others,
      [LAYER.current]: current,
    },
    dotRadius: summary ? SUMMARY_DOT_RADIUS : DOT_RADIUS,
    // Se colocan antes las de clave menor: si dos se pisan, cede a punto la más
    // lejana de la actual en el orden del viaje.
    sortKey: ['abs', ['-', ['get', 'index'], currentIndex]] as ['abs', ['-', ['get', string], number]],
  };
}

/**
 * Capas del viaje, de abajo arriba. Todo son capas circle, line y symbol sobre
 * las dos sources GeoJSON, nunca marcadores de DOM (§2.5).
 */
export function tripLayers(
  palette: MapPalette,
  chapterColors: readonly string[],
  currentIndex: number,
  summary = false,
  numbered = false,
): LayerSpec[] {
  const color = chapterColor(palette, chapterColors);
  const fills = [...new Set(chapterColors)].flatMap((hex) => [hex, badgeFill(hex)]);
  const [label, output, ...rest] = fills;
  const fill: ColorValue =
    label === undefined || output === undefined
      ? ['get', 'color']
      : ['match', ['get', 'color'], label, output, ...rest, ['get', 'color']];
  const { filters, dotRadius, sortKey } = tripState(currentIndex, summary, numbered);
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const number = ['to-string', ['+', ['get', 'index'], 1]] as ['to-string', ['+', ['get', string], number]];
  const numberLayout = {
    'text-field': number,
    'text-font': [...LABEL_FONT_STACK],
    'icon-padding': 0,
    'text-padding': 0,
  };

  return [
    // Lo pendiente va debajo: donde la carretera se repite, gana lo ya recorrido.
    {
      id: LAYER.pendingCasing,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.pendingCasing],
      layout: lineLayout,
      paint: {
        'line-color': palette.casing,
        'line-width': PENDING_CASING_WIDTH,
        'line-dasharray': [0, DOT_STEP / PENDING_CASING_WIDTH],
      },
    },
    {
      id: LAYER.pending,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.pending],
      layout: lineLayout,
      paint: { 'line-color': color, 'line-width': PENDING_WIDTH, 'line-dasharray': [0, DOT_STEP / PENDING_WIDTH] },
    },
    {
      id: LAYER.casing,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.casing],
      layout: lineLayout,
      paint: { 'line-color': palette.casing, 'line-width': CASING_WIDTH },
    },
    {
      id: LAYER.legs,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.legs],
      layout: lineLayout,
      paint: { 'line-color': color, 'line-width': LEG_WIDTH },
    },
    {
      id: LAYER.dots,
      type: 'circle',
      source: SOURCE_STOPS,
      paint: {
        'circle-radius': dotRadius,
        'circle-color': fill,
        'circle-stroke-color': BADGE_TEXT,
        'circle-stroke-width': 2,
      },
    },
    // El nombre va por debajo de los números en la pila: MapLibre lo coloca
    // después, así que solo sale donde no pisa ninguno.
    {
      id: LAYER.name,
      type: 'symbol',
      source: SOURCE_STOPS,
      filter: filters[LAYER.name],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [...LABEL_FONT_STACK],
        'text-size': 14,
        'text-max-width': 11,
        'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
        'text-radial-offset': 1.7,
        'text-justify': 'auto',
      },
      paint: { 'text-color': palette.labelText, 'text-halo-color': palette.labelHalo, 'text-halo-width': 2 },
    },
    {
      id: LAYER.numbers,
      type: 'symbol',
      source: SOURCE_STOPS,
      filter: filters[LAYER.numbers],
      layout: {
        ...numberLayout,
        'icon-image': ['concat', 'trip-badge-', ['get', 'color']],
        'text-size': 12,
        'symbol-sort-key': sortKey,
      },
      paint: { 'text-color': BADGE_TEXT },
    },
    {
      // Arriba del todo y sin ceder nunca; las demás sí ceden ante ella.
      id: LAYER.current,
      type: 'symbol',
      source: SOURCE_STOPS,
      filter: filters[LAYER.current],
      layout: {
        ...numberLayout,
        'icon-image': ACTIVE_BADGE_ID,
        'text-size': 16,
        'icon-allow-overlap': true,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': BADGE_TEXT },
    },
  ];
}

/** Zona táctil de una parada: un círculo de 44 px de diámetro. */
const TAP_RADIUS = 22;
/** Diferencia de distancia que el dedo no distingue. */
const TAP_TIE = 8;

interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * La parada que se toca: la más cercana al dedo dentro de la zona táctil. Entre
 * las que están casi a la misma distancia (el viaje pasa dos veces por el
 * sitio) gana la más próxima a la actual en el orden, que es la activa o la que
 * enseña el número. `stops` son las paradas ya en píxeles.
 */
export function tappedStop(point: ScreenPoint, stops: readonly ScreenPoint[], currentIndex: number): number | null {
  const near = stops
    .map((stop, index) => ({ index, distance: Math.hypot(stop.x - point.x, stop.y - point.y) }))
    .filter(({ distance }) => distance <= TAP_RADIUS);
  const nearest = Math.min(...near.map(({ distance }) => distance));
  const [winner] = near
    .filter(({ distance }) => distance <= nearest + TAP_TIE)
    // Estable: con el mismo salto gana la anterior, como al colocar los números.
    .sort((a, b) => Math.abs(a.index - currentIndex) - Math.abs(b.index - currentIndex));
  return winner?.index ?? null;
}
