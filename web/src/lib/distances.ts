import type { components } from '@/api/schema';

type TripGeometry = components['schemas']['TripGeometry'];

/** Distancia y duración por carretera del tramo que llega a una parada. */
export interface Leg {
  distanceM: number;
  durationS: number | null;
}

/** "7,4 km" por debajo de 10 km, "132 km" desde ahí. */
export function formatDistance(meters: number): string {
  const km = meters / 1000;
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km).toLocaleString('es-ES')} km`;
}

/** "1 h 50 min", "2 h" o "45 min"; nunca menos de "1 min". */
export function formatDuration(seconds: number): string {
  const total = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** "132 km · 1 h 50 min por carretera". */
export function legLabel(leg: Leg): string {
  const parts = [formatDistance(leg.distanceM), ...(leg.durationS === null ? [] : [formatDuration(leg.durationS)])];
  return `${parts.join(' · ')} por carretera`;
}

/** Los tramos con datos de carretera, por id de la parada de llegada. Solo los que salen de OSRM los tienen. */
export function legsFromGeometry(geometry: TripGeometry): Record<string, Leg> {
  const legs: Record<string, Leg> = {};
  for (const { properties } of geometry.features) {
    if (properties.distanceM == null) continue;
    legs[properties.stopId] = { distanceM: properties.distanceM, durationS: properties.durationS ?? null };
  }
  return legs;
}
