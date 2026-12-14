import type { MapLibreMap } from 'maplibre-gl';
import { LABEL_FONT_STACK, type MapPalette, type StyleSpec } from '@/lib/basemap';

/** `maplibre-gl` no reexporta los tipos del style-spec, así que se sacan de las firmas. */
export type LayerSpec = StyleSpec['layers'][number];
export type Filter = NonNullable<Parameters<MapLibreMap['setFilter']>[1]>;
type CirclePaint = NonNullable<Extract<LayerSpec, { type: 'circle' }>['paint']>;
type ColorValue = NonNullable<CirclePaint['circle-color']>;

export const SOURCE_LEGS = 'trip-legs';
export const SOURCE_STOPS = 'trip-stops';

export const LAYER = {
  casing: 'trip-legs-casing',
  pendingLegs: 'trip-legs-pending',
  travelledLegs: 'trip-legs-travelled',
  halo: 'trip-stop-halo',
  nextRing: 'trip-stop-next',
  visitedStops: 'trip-stops-visited',
  pendingStops: 'trip-stops-pending',
  currentStop: 'trip-stop-current',
  label: 'trip-stop-label',
} as const;

type LayerId = (typeof LAYER)[keyof typeof LAYER];
/** Las capas que cambian con la parada actual: todas menos el casing. */
type IndexedLayerId = Exclude<LayerId, typeof LAYER.casing>;

/** Las capas de paradas que responden al ratón. */
export const STOP_LAYER_IDS: readonly string[] = [
  LAYER.visitedStops,
  LAYER.pendingStops,
  LAYER.currentStop,
];

const STOP_RADIUS = 4.5;
const NEXT_RING_RADIUS = 9;
const CURRENT_RADIUS = 7.5;
const HALO_RADIUS = 15;

const byIndex = (operator: '<' | '>' | '>=' | '==' | '!=', index: number): Filter => [
  operator,
  ['get', 'index'],
  index,
];

/** Ningún feature tiene índice negativo: el filtro que no deja pasar nada. */
const NONE = -1;

/**
 * Filtro de cada capa que depende de la parada actual. Cambiar de parada es
 * aplicar estos filtros, sin volver a cargar datos: el leg `k` está recorrido
 * cuando `k < index`, igual que las paradas visitadas.
 *
 * Con `preview` (la portada) el viaje entero se pinta como recorrido, con sus
 * colores, y solo la parada `index` se marca: es por donde se empieza.
 */
export function filtersFor(index: number, preview = false): Record<IndexedLayerId, Filter> {
  if (preview) {
    return {
      [LAYER.pendingLegs]: byIndex('<', NONE),
      [LAYER.travelledLegs]: byIndex('>', NONE),
      [LAYER.halo]: byIndex('==', index),
      [LAYER.nextRing]: byIndex('<', NONE),
      [LAYER.visitedStops]: byIndex('!=', index),
      [LAYER.pendingStops]: byIndex('<', NONE),
      [LAYER.currentStop]: byIndex('==', index),
      [LAYER.label]: byIndex('==', index),
    };
  }
  return {
    [LAYER.pendingLegs]: byIndex('>=', index),
    [LAYER.travelledLegs]: byIndex('<', index),
    [LAYER.halo]: byIndex('==', index),
    [LAYER.nextRing]: byIndex('==', index + 1),
    [LAYER.visitedStops]: byIndex('<', index),
    [LAYER.pendingStops]: byIndex('>', index),
    [LAYER.currentStop]: byIndex('==', index),
    [LAYER.label]: byIndex('==', index),
  };
}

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

/**
 * Capas del viaje, de abajo arriba: casing, tramos recorridos, tramos
 * pendientes, halo de la actual, anillo de la siguiente, paradas visitadas, pendientes, la actual y su
 * nombre. Lo pendiente va sobre lo recorrido para que no desaparezca cuando la
 * ruta vuelve por donde ya pasó. Todo son capas circle, line y symbol sobre las dos sources GeoJSON,
 * nunca marcadores de DOM (§2.5).
 */
export function tripLayers(
  palette: MapPalette,
  chapterColors: readonly string[],
  currentIndex: number,
  preview = false,
): LayerSpec[] {
  const color = chapterColor(palette, chapterColors);
  const filters = filtersFor(currentIndex, preview);
  const lineLayout = { 'line-cap': 'round', 'line-join': 'round' } as const;

  return [
    {
      id: LAYER.casing,
      type: 'line',
      source: SOURCE_LEGS,
      layout: lineLayout,
      paint: { 'line-color': palette.casing, 'line-width': 6 },
    },
    {
      id: LAYER.travelledLegs,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.travelledLegs],
      layout: lineLayout,
      paint: { 'line-color': color, 'line-width': 3.5 },
    },
    {
      id: LAYER.pendingLegs,
      type: 'line',
      source: SOURCE_LEGS,
      filter: filters[LAYER.pendingLegs],
      layout: lineLayout,
      // El dasharray va en múltiplos del ancho: un trazo nulo con remate
      // redondo se ve como un punto.
      paint: { 'line-color': palette.pending, 'line-width': 2, 'line-dasharray': [0, 3] },
    },
    {
      id: LAYER.halo,
      type: 'circle',
      source: SOURCE_STOPS,
      filter: filters[LAYER.halo],
      paint: {
        'circle-radius': HALO_RADIUS,
        'circle-opacity': 0,
        'circle-stroke-color': color,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.75,
      },
    },
    {
      // «Por aquí sigues»: un anillo fino, más discreto que el halo de la
      // actual, alrededor de la parada a la que lleva «Siguiente».
      id: LAYER.nextRing,
      type: 'circle',
      source: SOURCE_STOPS,
      filter: filters[LAYER.nextRing],
      paint: {
        'circle-radius': NEXT_RING_RADIUS,
        'circle-opacity': 0,
        'circle-stroke-color': palette.labelText,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.6,
      },
    },
    {
      id: LAYER.visitedStops,
      type: 'circle',
      source: SOURCE_STOPS,
      filter: filters[LAYER.visitedStops],
      paint: {
        'circle-radius': STOP_RADIUS,
        'circle-color': color,
        'circle-stroke-color': palette.stopStroke,
        'circle-stroke-width': 2,
      },
    },
    {
      id: LAYER.pendingStops,
      type: 'circle',
      source: SOURCE_STOPS,
      filter: filters[LAYER.pendingStops],
      paint: {
        'circle-radius': STOP_RADIUS,
        'circle-color': palette.pendingFill,
        'circle-stroke-color': palette.pendingStroke,
        'circle-stroke-width': 2,
        // Lo que falta por recorrer pesa menos que lo recorrido.
        'circle-opacity': 0.8,
        'circle-stroke-opacity': 0.8,
      },
    },
    {
      id: LAYER.currentStop,
      type: 'circle',
      source: SOURCE_STOPS,
      filter: filters[LAYER.currentStop],
      paint: {
        'circle-radius': CURRENT_RADIUS,
        'circle-color': color,
        'circle-stroke-color': palette.stopStroke,
        'circle-stroke-width': 2,
      },
    },
    {
      id: LAYER.label,
      type: 'symbol',
      source: SOURCE_STOPS,
      filter: filters[LAYER.label],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [...LABEL_FONT_STACK],
        'text-size': 14,
        // Sin esto MapLibre parte en dos líneas los nombres de más de 10 em.
        'text-max-width': 100,
        // A la derecha del marcador, fuera del halo.
        'text-anchor': 'left',
        'text-offset': [1.6, 0],
        // Es la parada que se está mirando: se muestra aunque tape rótulos del fondo.
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': palette.labelText,
        'text-halo-color': palette.labelHalo,
        'text-halo-width': 2,
      },
    },
  ];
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
