/**
 * La llegada a una parada: mientras la cámara va, manda el mapa; al llegar,
 * manda la foto. El momento lo guarda el store (`arrival`) y de él leen el mapa,
 * el panel y las tarjetas.
 */

/** Lo que dura el vuelo de una parada a otra. */
export const ARRIVAL_FLIGHT_MS = 1500;
/** Lo que tarda en entrar la foto ya en la parada (`.arrival-in`, global.css). */
export const ARRIVAL_PHOTO_MS = 350;

/**
 * `travelling`: en camino, sin foto. `arriving`: se acaba de llegar y la foto
 * está entrando. `there`: puesta, sin nada que animar.
 */
export type Arrival = 'travelling' | 'arriving' | 'there';

/** El avance del tramo que se dibuja, de 0 a 1: arranca y frena suave. */
export function easeInOutCubic(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}
