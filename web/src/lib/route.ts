import bbox from '@turf/bbox';
import bezierSpline from '@turf/bezier-spline';
import greatCircle from '@turf/great-circle';
import { lineString } from '@turf/helpers';
import type { BBox, MultiPoint, Position } from 'geojson';
import type { Stop, TravelMode, Trip } from '@/lib/schema';

/**
 * Geometría real de carretera por tramo, indexada por el id de la parada a la
 * que llega el tramo. La sirve la API (`/geometry`).
 */
export type GeometryTable = Record<string, Position[]>;

/** Puntos del arco de gran círculo; ni muy poligonal ni carga de más el mapa. */
const ARC_POINTS = 64;

/**
 * Modos que no siguen carreteras: se dibujan como arco de gran círculo en vez
 * de con la geometría real o el spline decorativo.
 */
const ARC_MODES: ReadonlySet<TravelMode> = new Set(['plane', 'train', 'boat']);

/** El tramo se dibuja como arco, así que no hay carretera que medir. */
export function isArcMode(mode: TravelMode | null | undefined): boolean {
  return mode != null && ARC_MODES.has(mode);
}

function arcCoordinates(from: Stop, to: Stop): Position[] {
  const arc = greatCircle(from.coords, to.coords, { npoints: ARC_POINTS });
  if (arc.geometry.type !== 'LineString') {
    throw new Error(
      `El tramo "${from.id}" → "${to.id}" cruza el antimeridiano: ` +
        'el arco de gran círculo da un MultiLineString y no se puede usar tal cual.',
    );
  }
  return arc.geometry.coordinates;
}

function legCoordinates(from: Stop, to: Stop, geometries: GeometryTable): Position[] {
  if (isArcMode(to.arrivalMode)) return arcCoordinates(from, to);

  const roadRoute = geometries[to.id];
  if (roadRoute !== undefined) return roadRoute;

  const line = lineString([from.coords, ...to.arrivalVia, to.coords]);
  return bezierSpline(line).geometry.coordinates;
}

/**
 * Fuerza los extremos exactos de la parada. Ni el arco ni, sobre todo, una
 * ruta real de un motor de rutas (que "engancha" el punto pedido a la
 * carretera más cercana) garantizan caer justo en la coordenada de la parada.
 */
function snapEndpoints(coordinates: readonly Position[], from: Position, to: Position): Position[] {
  if (coordinates.length < 2) return [from, to];
  return [from, ...coordinates.slice(1, -1), to];
}

/**
 * Geometría del tramo de llegada de cada parada salvo la primera: el elemento
 * `i` va de la parada `i` a la `i + 1`. Tres fuentes, en orden de prioridad:
 *
 * 1. Arco de gran círculo si el `arrivalMode` no sigue carreteras (avión, tren,
 *    barco).
 * 2. Geometría real de carretera, si `geometries` la trae para esa parada.
 * 3. El spline decorativo (`[from, ...arrivalVia, to]` → `bezierSpline`): cada
 *    parada cae exactamente sobre la línea y la ruta parcial es la
 *    concatenación de los primeros N tramos. Dos puntos sin `arrivalVia` dan la
 *    recta.
 *
 * Sea cual sea la fuente, `snapEndpoints` fuerza que empiece y acabe justo en
 * las coordenadas de la parada.
 *
 * Es lo caro de todo esto, así que se calcula una vez por viaje:
 * `legsCollection` y `tripBounds` parten de lo que devuelve.
 */
export function legGeometries(trip: Trip, geometries: GeometryTable): Position[][] {
  return trip.stops.slice(1).map((to, index) => {
    const from = trip.stops[index];
    if (from === undefined) {
      throw new Error(`El tramo hacia "${to.id}" no tiene parada de salida: los datos no han pasado por el loader.`);
    }
    return snapEndpoints(legCoordinates(from, to, geometries), from.coords, to.coords);
  });
}
/**
 * Bounding box de todo el viaje: todas las paradas y todos los tramos de ruta,
 * que con un `via` pueden salirse del rectángulo de las paradas. Es el encuadre
 * del botón de vista general del mapa.
 */
export function tripBounds(trip: Trip, geometries: readonly Position[][]): BBox {
  const coordinates: Position[] = [...trip.stops.map((stop) => stop.coords), ...geometries.flat()];
  const points: MultiPoint = { type: 'MultiPoint', coordinates };
  return bbox(points);
}


/**
 * El principio de una línea, hasta la fracción `fraction` de su longitud (en
 * grados: para dibujarla avanzando basta). Siempre con dos puntos como mínimo.
 */
export function cutLine(coordinates: readonly Position[], fraction: number): Position[] {
  const [first, ...rest] = coordinates;
  if (first === undefined) return [];
  const lengths = rest.map((point, i) => {
    const previous = coordinates[i] ?? first;
    return Math.hypot((point[0] ?? 0) - (previous[0] ?? 0), (point[1] ?? 0) - (previous[1] ?? 0));
  });
  let left = lengths.reduce((total, length) => total + length, 0) * Math.min(1, Math.max(0, fraction));
  const cut: Position[] = [first];
  let from = first;
  for (const [i, to] of rest.entries()) {
    const length = lengths[i] ?? 0;
    if (length >= left) {
      const part = length === 0 ? 0 : left / length;
      cut.push([(from[0] ?? 0) + ((to[0] ?? 0) - (from[0] ?? 0)) * part, (from[1] ?? 0) + ((to[1] ?? 0) - (from[1] ?? 0)) * part]);
      return cut;
    }
    cut.push(to);
    left -= length;
    from = to;
  }
  return cut.length < 2 ? [first, first] : cut;
}
