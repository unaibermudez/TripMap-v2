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
 * El icono dice qué pinta: las fotos (`p:`, o `s:` si es la elegida) o el rótulo (`t:`), y los viajes del
 * grupo, cada uno con su coma. Los grupos llevan la lista en `m`, que acumula la source (`clusterProperties`).
 */
export function parseIconId(id: string): { label: boolean; selected: boolean; slugs: string[] } | null {
  const match = /^([pst]):(.+)$/.exec(id);
  if (match === null) return null;
  const slugs = (match[2] ?? '').split(',').filter((slug) => slug !== '');
  return slugs.length === 0 ? null : { label: match[1] === 't', selected: match[1] === 's', slugs };
}

/** Lado del círculo de un viaje y de cada uno de un grupo, lo que se solapan y las medidas del rótulo. */
export const MARKER = { single: 58, grouped: 48, step: 26, centerY: 32, photos: 3, maxTitle: 140, titleLine: 17 } as const;

/** El tamaño del icono de fotos y el centro de cada círculo, para `count` viajes. */
export function markerLayout(count: number): { width: number; diameter: number; centers: number[] } {
  const diameter = count > 1 ? MARKER.grouped : MARKER.single;
  const shown = Math.min(Math.max(count, 1), MARKER.photos);
  const circles = diameter + (shown - 1) * MARKER.step;
  const width = circles + 8;
  return { width, diameter, centers: Array.from({ length: shown }, (_, i) => 4 + diameter / 2 + i * MARKER.step) };
}

/** El título en una o dos líneas de como mucho `max`, partiendo por palabras; lo que sobre, con puntos suspensivos. */
export function wrapTitle(title: string, max: number, measure: (text: string) => number): string[] {
  if (measure(title) <= max) return [title];
  const words = title.split(/\s+/).filter((word) => word !== '');
  // Si cabe entero en dos, el corte que las deja más parejas: sin una palabra suelta abajo.
  let balanced: string[] | undefined;
  let widest = Infinity;
  for (let cut = 1; cut < words.length; cut += 1) {
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const width = Math.max(...lines.map(measure));
    if (width <= max && width < widest) {
      balanced = lines;
      widest = width;
    }
  }
  if (balanced !== undefined) return balanced;
  let first = '';
  let used = 0;
  for (const word of words) {
    const next = first === '' ? word : `${first} ${word}`;
    if (measure(next) > max) break;
    first = next;
    used += 1;
  }
  // Una sola palabra que no cabe.
  if (used === 0) return [fitTitle(title, max, measure)];
  return [first, fitTitle(words.slice(used).join(' '), max, measure)];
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
