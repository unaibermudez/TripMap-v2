import { loadTrip } from '@/lib/loader';
import type { Coords, Trip, TripInput } from '@/lib/schema';

type StopInput = TripInput['chapters'][number]['stops'][number];

const COLORS = ['#c2410c', '#0f766e', '#1d4ed8'] as const;

/** Una parada de prueba: el nombre es el id en mayúsculas y llega en autobús salvo que se diga otra cosa. */
export function testStop(
  id: string,
  coords: Coords,
  extra: Partial<Omit<StopInput, 'id' | 'coords'>> = {},
): StopInput {
  return {
    id,
    name: id.toUpperCase(),
    country: 'MA',
    coords,
    dayStart: 1,
    title: id.toUpperCase(),
    body: '',
    arrivalMode: 'bus',
    ...extra,
  };
}

/**
 * Un viaje de prueba con un capítulo por entrada de `chapters` (ids y títulos
 * "norte"/"Norte", etc., con color distinto). La primera parada del viaje
 * pierde su llegada, que el loader no admite.
 */
export function testTrip(
  chapters: readonly (readonly [id: string, stops: readonly StopInput[]])[],
  startDate?: string,
): Trip {
  let first = true;
  return loadTrip({
    title: 'Prueba',
    ...(startDate === undefined ? {} : { startDate }),
    chapters: chapters.map(([id, stops], index) => ({
      id,
      title: id.charAt(0).toUpperCase() + id.slice(1),
      color: COLORS[index % COLORS.length],
      stops: stops.map((stop) => {
        if (!first) return stop;
        first = false;
        const { arrivalMode: _mode, ...rest } = stop;
        return rest;
      }),
    })),
  });
}
