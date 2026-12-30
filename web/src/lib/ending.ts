/**
 * El final del viaje: la cámara se aleja, se dibuja el trazado entero y sale la
 * última foto. El momento lo guarda el store (`ending`) y de él leen el mapa y
 * el cierre.
 */
import type { Position } from 'geojson';
import { writtenStopDate } from '@/lib/panelText';
import type { Photo, Stop, Trip } from '@/lib/schema';

export const END_ZOOM_MS = 1200;
export const END_DRAW_MS = 3000;
export const END_PHOTO_MS = 500;

/** `done`: todo puesto. Los anteriores se saltan con un toque o una tecla. */
export type Ending = 'zooming' | 'drawing' | 'revealing' | 'done';

export const isEndingPlaying = (ending: Ending | null): boolean => ending !== null && ending !== 'done';

/** La última foto que hay en el viaje, aunque la última parada no tenga ninguna. */
export function lastPhoto(trip: Pick<Trip, 'stops'>): { stop: Stop; photo: Photo } | null {
  for (let i = trip.stops.length - 1; i >= 0; i--) {
    const stop = trip.stops[i];
    const photo = stop?.photos.at(-1);
    if (stop !== undefined && photo !== undefined) return { stop, photo };
  }
  return null;
}

/** "Blue Lagoon, sábado 9 de mayo"; sin fecha de inicio, solo el nombre. */
export function lastPhotoCaption(startDate: string | undefined, stop: Stop): string {
  const date = writtenStopDate(startDate, stop);
  return date === undefined ? stop.name : `${stop.name}, ${date.charAt(0).toLowerCase()}${date.slice(1)}`;
}

/** Lo que mide el trazado hasta el final de cada tramo, en el plano. */
export function cumulativeLengths(legs: readonly (readonly Position[])[]): number[] {
  let total = 0;
  return legs.map((coordinates) => {
    for (let i = 1; i < coordinates.length; i++) {
      const from = coordinates[i - 1];
      const to = coordinates[i];
      // Un grado de longitud mide menos cuanto más lejos del ecuador.
      const shrink = Math.cos(((from?.[1] ?? 0) * Math.PI) / 180);
      total += Math.hypot(((to?.[0] ?? 0) - (from?.[0] ?? 0)) * shrink, (to?.[1] ?? 0) - (from?.[1] ?? 0));
    }
    return total;
  });
}

/**
 * Por dónde va el dibujo con el avance `progress`, de 0 a 1: cuántos tramos
 * están enteros y qué parte del siguiente.
 */
export function drawnRoute(cumulative: readonly number[], progress: number): { legs: number; fraction: number } {
  const total = cumulative.at(-1) ?? 0;
  if (progress >= 1 || total === 0) return { legs: cumulative.length, fraction: 0 };
  const reached = Math.max(0, progress) * total;
  const legs = cumulative.findIndex((end) => end > reached);
  if (legs === -1) return { legs: cumulative.length, fraction: 0 };
  const start = cumulative[legs - 1] ?? 0;
  return { legs, fraction: (reached - start) / ((cumulative[legs] ?? 0) - start) };
}
