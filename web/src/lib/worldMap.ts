import type { FeatureCollection, Point } from 'geojson';
import type { PublicTrip } from '@/lib/publicTrips';

/*
 * El mapa de la portada: cada viaje es un icono de una capa de símbolos (la foto y el título, dibujados
 * en un canvas) y los que quedan juntos se agrupan en uno solo. Aquí, lo que no necesita mapa ni DOM.
 */

/** Más cerca de aquí no se llega, y hasta aquí se agrupa: un grupo que no se separa se abre como lista. */
export const MAX_ZOOM = 12;

export interface TripPointProperties {
  slug: string;
}

/** Los viajes que tienen punto; los demás solo salen en el listado. */
export function tripPoints(trips: readonly PublicTrip[]): FeatureCollection<Point, TripPointProperties> {
  return {
    type: 'FeatureCollection',
    features: trips.flatMap(({ slug, point }) =>
      point === null || point.length < 2
        ? []
        : [{ type: 'Feature' as const, properties: { slug }, geometry: { type: 'Point' as const, coordinates: point } }],
    ),
  };
}

/** En píxeles. En globo se agrupa más, sobre todo en móvil, donde el mundo es pequeño. */
export function clusterRadius(phone: boolean, globe: boolean): number {
  if (globe) return phone ? 105 : 85;
  return phone ? 50 : 62;
}

export interface Camera {
  center: [number, number];
  zoom: number;
}

/** La vista de partida: en escritorio, el mundo entero; en móvil, centrada en Europa y África. */
export function worldCamera(width: number, height: number, phone: boolean, globe: boolean): Camera {
  if (phone) return { center: [5, 30], zoom: globe ? 1.45 : 0.7 };
  if (globe) return { center: [5, 30], zoom: Math.log2(Math.max(height, 1) / 215) + 0.42 };
  return { center: [20, 14], zoom: Math.max(1, Math.log2(Math.max(width, 1) / 512)) };
}

/**
 * El icono dice qué pinta: `p:` o `s:` (elegido) y los viajes del grupo, cada uno con su coma. Los
 * grupos llevan la lista en `m`, que acumula la source (`clusterProperties`).
 */
export function parseIconId(id: string): { selected: boolean; slugs: string[] } | null {
  const match = /^([ps]):(.+)$/.exec(id);
  if (match === null) return null;
  const slugs = (match[2] ?? '').split(',').filter((slug) => slug !== '');
  return slugs.length === 0 ? null : { selected: match[1] === 's', slugs };
}

/** Lado del círculo de un viaje y de cada uno de un grupo, lo que se solapan y el alto del icono. */
export const MARKER = { single: 58, grouped: 48, step: 26, height: 86, centerY: 32, photos: 3, maxTitle: 170 } as const;

/** El tamaño del icono y el centro de cada círculo, para `count` viajes y un rótulo de `textWidth`. */
export function markerLayout(count: number, textWidth: number): { width: number; diameter: number; centers: number[] } {
  const diameter = count > 1 ? MARKER.grouped : MARKER.single;
  const shown = Math.min(Math.max(count, 1), MARKER.photos);
  const circles = diameter + (shown - 1) * MARKER.step;
  const width = Math.ceil(Math.max(circles, textWidth) + 16);
  return { width, diameter, centers: Array.from({ length: shown }, (_, i) => (width - circles) / 2 + diameter / 2 + i * MARKER.step) };
}

/** El título recortado con puntos suspensivos hasta que quepa en `max`, según mida `measure`. */
export function fitTitle(title: string, max: number, measure: (text: string) => number): string {
  if (measure(title) <= max) return title;
  const letters = Array.from(title);
  while (letters.length > 1) {
    letters.pop();
    const cut = `${letters.join('').trimEnd()}…`;
    if (measure(cut) <= max) return cut;
  }
  return title;
}

/** El cuadrado de la foto que se pinta en el círculo, respetando su punto de interés (`x% y%`). */
export function squareCrop(width: number, height: number, focus: string | null): { x: number; y: number; side: number } {
  const side = Math.min(width, height);
  const [fx = 50, fy = 50] = (focus ?? '').split(' ').map((part) => (part.endsWith('%') ? Number(part.slice(0, -1)) : Number.NaN));
  const fraction = (value: number): number => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 100) / 100 : 0.5);
  return { x: (width - side) * fraction(fx), y: (height - side) * fraction(fy), side };
}

/** A qué tamaño decodificar la foto: el lado corto a `side` píxeles, sin deformarla. */
export function decodeSize(width: number | null, height: number | null, side: number): { resizeWidth: number } | { resizeHeight: number } {
  return (width ?? 0) >= (height ?? 0) ? { resizeHeight: side } : { resizeWidth: side };
}
