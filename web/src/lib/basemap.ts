import type { MapLibreMap } from 'maplibre-gl';
import { darkenForContrast } from '@/lib/color';

/**
 * `maplibre-gl` no reexporta el tipo del style-spec, así que se saca de la
 * firma, igual que el de los filtros en `mapLayers.ts`.
 */
export type StyleSpec = Exclude<NonNullable<Parameters<MapLibreMap['setStyle']>[0]>, string>;

export type BasemapId = 'positron' | 'satellite';

export interface Basemap {
  readonly id: BasemapId;
  readonly label: string;
  /** URL del style cuando lo sirve un tercero, o el style entero si lo montamos aquí. */
  readonly style: string | StyleSpec;
  /** Colores de la ruta y los marcadores sobre este fondo. */
  readonly palette: MapPalette;
}

/**
 * Cómo se pintan la ruta y las paradas sobre cada fondo. Lo recorrido y lo
 * visitado llevan el color del capítulo; lo pendiente, un neutro que contrasta
 * con el fondo.
 */
export interface MapPalette {
  /** Borde ancho bajo todos los tramos: separa la ruta de lo que tenga debajo. */
  readonly casing: string;
  /** Tramos por recorrer, punteados. */
  readonly pending: string;
  /** Borde de las paradas visitadas y de la actual. */
  readonly stopStroke: string;
  readonly pendingFill: string;
  readonly pendingStroke: string;
  readonly labelText: string;
  readonly labelHalo: string;
  /** Color con el que se pinta en el mapa lo que lleva el color de un capítulo. */
  readonly chapterColor: (hex: string) => string;
}

/**
 * Servidor de glyphs de Carto, el mismo que usa Positron pero sin el segmento
 * de versión, que caduca. Se comprobó que responde 200 para esta pila.
 */
export const GLYPHS_URL = 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf';

/** Pila de la etiqueta de la parada actual; es la que usa Positron para sus rótulos en negrita. */
export const LABEL_FONT_STACK: readonly string[] = [
  'Montserrat SemiBold',
  'Open Sans Bold',
  'Noto Sans Regular',
];

/** Brillo máximo de la foto de satélite: el velo oscuro del diseño. */
export const SATELLITE_BRIGHTNESS_MAX = 0.78;

/**
 * Style de la vista de satélite. Se escribe a mano porque las teselas de Esri
 * son un servicio de imágenes, no un style: son raster y no necesitan sprite.
 * Los glyphs sí hacen falta, para la etiqueta de la parada actual. La capa de
 * referencia va encima y trae los topónimos y las fronteras, que en la foto
 * sola no están.
 *
 * `attribution` en cada source es lo que muestra el control de atribución, que
 * es la condición de uso del servicio, igual que con Positron (§2.3).
 */
const SATELLITE_STYLE: StyleSpec = {
  version: 8,
  glyphs: GLYPHS_URL,
  sources: {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        'Imágenes: <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>, ' +
        'Maxar, Earthstar Geographics y la comunidad de usuarios SIG',
    },
    'esri-places': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '<a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>',
    },
  },
  layers: [
    // El diseño oscurece la foto con un velo de basalto al 22 % para que las
    // placas y la ruta destaquen; aquí se aproxima bajando el brillo máximo.
    // Solo a la imagen: las etiquetas de referencia se quedan como están.
    {
      id: 'esri-imagery',
      type: 'raster',
      source: 'esri-imagery',
      paint: { 'raster-brightness-max': SATELLITE_BRIGHTNESS_MAX },
    },
    // Los topónimos vienen en inglés y en la imagen: no se pueden traducir, así
    // que se atenúan para que no compitan con la ruta ni con las placas.
    { id: 'esri-places', type: 'raster', source: 'esri-places', paint: { 'raster-opacity': 0.55 } },
  ],
};

const BASEMAPS: Record<BasemapId, Basemap> = {
  positron: {
    id: 'positron',
    label: 'Mapa',
    // Positron se sirve sin token y trae en su style la atribución de OSM y CARTO (§2.3).
    style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
    // Sobre el fondo claro el color del capítulo se oscurece hasta 3:1 con el blanco.
    palette: {
      casing: 'rgba(255, 255, 255, 0.9)',
      pending: '#5B6B71',
      stopStroke: '#FFFFFF',
      pendingFill: '#FFFFFF',
      pendingStroke: '#5B6B71',
      labelText: '#0C1215',
      labelHalo: '#FFFFFF',
      chapterColor: (hex) => darkenForContrast(hex),
    },
  },
  satellite: {
    id: 'satellite',
    label: 'Satélite',
    style: SATELLITE_STYLE,
    // Lo pendiente va en blanco punteado: el casing oscuro lo separa de las
    // fronteras blancas de la capa de referencia.
    palette: {
      casing: 'rgba(6, 10, 12, 0.55)',
      pending: 'rgba(244, 247, 248, 0.85)',
      stopStroke: '#0C1215',
      pendingFill: '#0C1215',
      pendingStroke: '#F4F7F8',
      labelText: '#FFFFFF',
      labelHalo: '#0C1215',
      chapterColor: (hex) => hex,
    },
  },
};

/** El satélite es el basemap de partida, a petición del autor. */
export const DEFAULT_BASEMAP_ID: BasemapId = 'satellite';

/** En el orden en que los ofrece el selector: SATÉLITE / MAPA, como en el diseño. */
export const BASEMAP_LIST: readonly Basemap[] = [BASEMAPS.satellite, BASEMAPS.positron];

export function basemapById(id: BasemapId): Basemap {
  return BASEMAPS[id];
}

/**
 * El style del minimapa de la galería: en el diseño es solo la foto, sin la
 * capa de referencia, cuyos topónimos y fronteras tapan el punto a esa
 * escala. La atribución de Esri sigue, porque la trae la source de la imagen.
 * Positron se queda como está.
 */
export function minimapStyle(basemap: Basemap): string | StyleSpec {
  const { style } = basemap;
  if (typeof style === 'string') return style;
  const { 'esri-places': _places, ...sources } = style.sources;
  return {
    ...style,
    sources,
    layers: style.layers.filter((layer) => !('source' in layer) || layer.source !== 'esri-places'),
  };
}

/** El basemap al que cambia el botón de móvil: con dos, siempre el que no está. */
export function otherBasemap(id: BasemapId): Basemap {
  return id === 'satellite' ? BASEMAPS.positron : BASEMAPS.satellite;
}
