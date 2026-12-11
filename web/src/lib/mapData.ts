import type { FeatureCollection, LineString, Point, Position } from 'geojson';
import type { Trip } from '@/lib/schema';

/** Lo que cada punto del mapa necesita saber de su parada. */
export interface StopProperties {
  /** Posición en `trip.stops`: es lo que se le pasa a `goToStop` al hacer click. */
  index: number;
  id: string;
  name: string;
  /** Color del capítulo al que pertenece la parada. */
  color: string;
}

/** Lo que cada tramo del mapa necesita saber de su leg. */
export interface LegProperties {
  /** El tramo `index` va de la parada `index` a la siguiente (es la llegada de esta última). */
  index: number;
  /** Color del capítulo de la parada de llegada. */
  color: string;
}

function chapterColors(trip: Trip): Map<string, string> {
  return new Map(trip.chapters.map((chapter) => [chapter.id, chapter.color]));
}

function colorOf(colors: Map<string, string>, stop: Trip['stops'][number]): string {
  const color = colors.get(stop.chapterId);
  if (color === undefined) {
    throw new Error(
      `La parada "${stop.id}" apunta al capítulo "${stop.chapterId}", que no ` +
        'existe: los datos no han pasado por el loader.',
    );
  }
  return color;
}

/** Las paradas como source GeoJSON, nunca como marcadores de DOM (§2.5). */
export function stopsCollection(trip: Trip): FeatureCollection<Point, StopProperties> {
  const colors = chapterColors(trip);

  return {
    type: 'FeatureCollection',
    features: trip.stops.map((stop, index) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: stop.coords },
      properties: { index, id: stop.id, name: stop.name, color: colorOf(colors, stop) },
    })),
  };
}

/**
 * Una línea por leg, con la geometría que ya calculó `legGeometries`. Lo
 * recorrido y lo pendiente se separan con filtros por `index`, sin tocar los
 * datos: la ruta hasta la parada N son los N primeros features.
 */
export function legsCollection(
  trip: Trip,
  geometries: readonly Position[][],
): FeatureCollection<LineString, LegProperties> {
  const colors = chapterColors(trip);

  return {
    type: 'FeatureCollection',
    features: geometries.map((coordinates, index) => {
      const to = trip.stops[index + 1];
      if (to === undefined) {
        throw new Error(`El leg ${index} no tiene parada de llegada: hay más legs que paradas.`);
      }
      return {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates },
        properties: { index, color: colorOf(colors, to) },
      };
    }),
  };
}

/**
 * Índice de parada que lleva un feature del mapa. MapLibre entrega las
 * propiedades sin tipar, así que se comprueban antes de navegar con ellas.
 */
export function stopIndexOf(properties: unknown): number | null {
  if (typeof properties !== 'object' || properties === null) return null;
  if (!('index' in properties)) return null;

  const index: unknown = properties.index;
  return typeof index === 'number' && Number.isInteger(index) && index >= 0 ? index : null;
}
