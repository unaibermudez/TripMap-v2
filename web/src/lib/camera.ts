import type { Coords } from '@/lib/schema';
import { samePadding, type Padding, type Size } from '@/lib/layout';

/** Destino de un vuelo a una parada en curso, para retomarlo si cambia el padding. */
export interface Flight {
  center: Coords;
  zoom: number;
}

/** Lo último que se encuadró: de ahí sale si la cámara tiene que moverse. */
export interface Framing {
  stopIndex: number;
  isOverview: boolean;
  padding: Padding;
  /** `framingRequest` del store: si cambia, hay que volver a encuadrar. */
  request: number;
}

/** Lo que la cámara sabe de sí misma en el momento de decidir. */
export interface CameraContext {
  /** El encuadre anterior; `null` antes del primero. */
  previous: Framing | null;
  next: Framing;
  /** Coordenadas de la parada de `next.stopIndex`. */
  stopCoords: Coords;
  /** Zoom de una parada en este tamaño (`focusZoom`). */
  focusZoom: number;
  /**
   * El zoom que encuadra la parada con sus vecinas (`neighbourZoom`):
   * manda sobre el que tuviera el mapa.
   */
  frameZoom?: number | undefined;
  isMoving: boolean;
  /** El vuelo a una parada que está en marcha, si lo hay. */
  flight: Flight | null;
  zoom: number;
  /** La persona ha movido o ampliado el mapa y lo que cambia es el panel o el tamaño: su vista se queda. */
  keepView?: boolean;
}

export type CameraMove =
  | { type: 'none' }
  /** Encuadrar el viaje entero (`fitBounds`). */
  | { type: 'fit'; animate: boolean }
  | { type: 'fly'; center: Coords; zoom: number }
  | { type: 'jump'; center: Coords; zoom: number }
  /** Solo cambiar el padding, sin mover el centro ni el zoom. */
  | { type: 'repad' }
  /** Cambiar el padding sin reencuadrar (`keptAnchor`). */
  | { type: 'keep' };

/**
 * Cómo tiene que moverse la cámara para pasar del encuadre anterior al nuevo.
 * El padding de `next` acompaña siempre al movimiento.
 */
export function cameraMove({
  previous,
  next,
  stopCoords,
  focusZoom,
  frameZoom,
  isMoving,
  flight,
  zoom,
  keepView = false,
}: CameraContext): CameraMove {
  const viewChanged =
    previous === null ||
    previous.stopIndex !== next.stopIndex ||
    previous.isOverview !== next.isOverview ||
    previous.request !== next.request;
  if (!viewChanged && samePadding(previous.padding, next.padding)) return { type: 'none' };

  // Lo primero salta: no hay nada de donde venir. Y si solo ha cambiado lo que
  // tapan las placas (la hoja, el tamaño), se reencuadra en el sitio.
  const animate = previous !== null && viewChanged;

  if (!viewChanged && keepView) return { type: 'keep' };

  if (next.isOverview) return { type: 'fit', animate: animate || isMoving };

  if (!viewChanged) {
    // Cambiar el padding con un salto cortaría el vuelo a medias: se retoma
    // hacia el mismo sitio.
    if (flight !== null && isMoving) return { type: 'fly', ...flight, zoom: frameZoom ?? flight.zoom };
    // Con otro hueco libre, las vecinas piden otro zoom.
    return frameZoom === undefined ? { type: 'repad' } : { type: 'jump', center: stopCoords, zoom: frameZoom };
  }

  // Al llegar de la vista general o al arrancar se acerca a la parada; entre
  // paradas se respeta el zoom que haya puesto el usuario. A mitad de un vuelo
  // el zoom del mapa es el del alejamiento intermedio: el que vale es el de su
  // destino, o cada tecla pulsada deprisa alejaría un poco más.
  const targetZoom =
    frameZoom ?? (previous === null || previous.isOverview ? focusZoom : (flight?.zoom ?? zoom));
  return { type: animate ? 'fly' : 'jump', center: stopCoords, zoom: targetZoom };
}

interface Viewport {
  size: Size;
  padding: Padding;
}

/** El centro del hueco de mapa que deja `padding`. */
const gapCentre = ({ size, padding }: Viewport): [number, number] => [
  (padding.left + size.width - padding.right) / 2,
  (padding.top + size.height - padding.bottom) / 2,
];

/**
 * El píxel de ahora cuyo punto del mapa tiene que ser el centro al pasar a `next`
 * sin reencuadrar. Si solo cambian las placas, nada se mueve en pantalla. Si
 * cambia el tamaño, lo que estaba en el centro del hueco sigue en él: MapLibre ya
 * lo ha desplazado la mitad de lo que ha crecido la ventana.
 */
export function keptAnchor(previous: Viewport, next: Viewport): [number, number] {
  const dx = next.size.width - previous.size.width;
  const dy = next.size.height - previous.size.height;
  if (dx === 0 && dy === 0) return gapCentre(next);
  const [x, y] = gapCentre(previous);
  return [x + dx / 2, y + dy / 2];
}

/** Lo que se puede desviar la cámara sin que deje de darse por encuadrada. */
const FRAMED_OFFSET = 32;
const FRAMED_ZOOM = 0.35;

interface Point {
  x: number;
  y: number;
}

/**
 * Si lo encuadrado sigue en su sitio: `target` es donde está ahora en pantalla,
 * que debería caer en el centro del hueco que deja `padding`, al zoom `targetZoom`.
 */
export function isFramed(target: Point, size: Size, padding: Padding, zoom: number, targetZoom: number): boolean {
  const [x, y] = gapCentre({ size, padding });
  return Math.hypot(target.x - x, target.y - y) <= FRAMED_OFFSET && Math.abs(zoom - targetZoom) <= FRAMED_ZOOM;
}

/** Topes del encuadre con las vecinas: paradas a miles de kilómetros o a pocos metros. */
export const NEIGHBOUR_MIN_ZOOM = 3;
export const NEIGHBOUR_MAX_ZOOM = 12;
/** Aire entre una vecina y el borde del hueco, para que se vea su marcador. */
const NEIGHBOUR_MARGIN = 32;
/**
 * Medio hueco mínimo: en apaisado, entre los días y las tarjetas quedan unas
 * decenas de píxeles, y ajustarse a ellas alejaría el mapa hasta medio continente.
 */
const NEIGHBOUR_MIN_HALF = 48;
/** Lado del mundo en píxeles a zoom 0 (MapLibre). */
const WORLD_PX = 512;

/** Web Mercator en unidades de «mundo entero», de 0 a 1. */
function mercator([lng, lat]: Coords): [number, number] {
  const phi = (Math.min(85, Math.max(-85, lat)) * Math.PI) / 180;
  return [lng / 360 + 0.5, 0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI)];
}

/**
 * El zoom al que la parada `index`, centrada en el hueco que deja `padding`,
 * enseña también la anterior y la siguiente, con los topes de arriba. Con una
 * sola parada no hay vecinas: `fallback`.
 */
export function neighbourZoom(
  stops: readonly { coords: Coords }[],
  index: number,
  size: Size,
  padding: Padding,
  fallback: number,
): number {
  const stop = stops[index];
  const neighbours = [stops[index - 1], stops[index + 1]].filter((other) => other !== undefined);
  if (stop === undefined || neighbours.length === 0) return fallback;

  const halfWidth = Math.max(NEIGHBOUR_MIN_HALF, (size.width - padding.left - padding.right) / 2 - NEIGHBOUR_MARGIN);
  const halfHeight = Math.max(NEIGHBOUR_MIN_HALF, (size.height - padding.top - padding.bottom) / 2 - NEIGHBOUR_MARGIN);
  const [x, y] = mercator(stop.coords);

  const zooms = neighbours.map((other) => {
    const [otherX, otherY] = mercator(other.coords);
    // Por el antimeridiano si por ahí están más cerca.
    const dx = Math.min(Math.abs(otherX - x), 1 - Math.abs(otherX - x));
    const dy = Math.abs(otherY - y);
    return Math.min(Math.log2(halfWidth / (dx * WORLD_PX)), Math.log2(halfHeight / (dy * WORLD_PX)));
  });
  return Math.min(NEIGHBOUR_MAX_ZOOM, Math.max(NEIGHBOUR_MIN_ZOOM, Math.min(...zooms)));
}

/**
 * Si el zoom está en un tope. Además de `minZoom`, MapLibre no deja que el mundo
 * sea más bajo que la ventana, y ese suelo no lo dice `getMinZoom`.
 */
export function zoomEdges(zoom: number, minZoom: number, maxZoom: number, height: number): { atMin: boolean; atMax: boolean } {
  const floor = Math.max(minZoom, Math.log2(height / WORLD_PX));
  return { atMin: zoom <= floor + 0.01, atMax: zoom >= maxZoom - 0.01 };
}
