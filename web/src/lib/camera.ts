import type { Coords } from '@/lib/schema';
import { samePadding, type Padding } from '@/lib/layout';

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
  isScrubbing: boolean;
  isMoving: boolean;
  /** El vuelo a una parada que está en marcha, si lo hay. */
  flight: Flight | null;
  zoom: number;
}

export type CameraMove =
  | { type: 'none' }
  /** Encuadrar el viaje entero (`fitBounds`). */
  | { type: 'fit'; animate: boolean }
  | { type: 'fly'; center: Coords; zoom: number }
  | { type: 'jump'; center: Coords; zoom: number }
  /** Solo cambiar el padding, sin mover el centro ni el zoom. */
  | { type: 'repad' };

/**
 * Cómo tiene que moverse la cámara para pasar del encuadre anterior al nuevo.
 * El padding de `next` acompaña siempre al movimiento.
 */
export function cameraMove({
  previous,
  next,
  stopCoords,
  focusZoom,
  isScrubbing,
  isMoving,
  flight,
  zoom,
}: CameraContext): CameraMove {
  const viewChanged =
    previous === null ||
    previous.stopIndex !== next.stopIndex ||
    previous.isOverview !== next.isOverview;
  if (!viewChanged && samePadding(previous.padding, next.padding)) return { type: 'none' };

  // Lo primero salta: no hay nada de donde venir. Mientras se arrastra el
  // cursor de la timeline el vuelo no daría tiempo a terminar antes del
  // siguiente cambio (§3.3). Y si solo ha cambiado lo que tapan las placas
  // (la hoja, el tamaño), se reencuadra en el sitio.
  const animate = previous !== null && viewChanged && !isScrubbing;

  if (next.isOverview) return { type: 'fit', animate: animate || isMoving };

  if (!viewChanged) {
    // Cambiar el padding con un salto cortaría el vuelo a medias: se retoma
    // hacia el mismo sitio.
    if (flight !== null && isMoving) return { type: 'fly', ...flight };
    return { type: 'repad' };
  }

  // Al llegar de la vista general o al arrancar se acerca a la parada; entre
  // paradas se respeta el zoom que haya puesto el usuario. A mitad de un vuelo
  // el zoom del mapa es el del alejamiento intermedio: el que vale es el de su
  // destino, o cada tecla pulsada deprisa alejaría un poco más.
  const targetZoom =
    previous === null || previous.isOverview ? focusZoom : (flight?.zoom ?? zoom);
  return { type: animate ? 'fly' : 'jump', center: stopCoords, zoom: targetZoom };
}
