import type { Position } from 'geojson';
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

const EARTH_RADIUS_M = 6_371_008.8;

/** Longitud de una línea `[lng, lat]` por la fórmula del semiverseno, en metros. */
export function lineMeters(coordinates: readonly Position[]): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  let meters = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const [fromLng = 0, fromLat = 0] = coordinates[i - 1] ?? [];
    const [toLng = 0, toLat = 0] = coordinates[i] ?? [];
    const h =
      Math.sin(radians(toLat - fromLat) / 2) ** 2 +
      Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(radians(toLng - fromLng) / 2) ** 2;
    meters += 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return meters;
}

/**
 * Metros de cada tramo por carretera, por id de la parada de llegada: los que
 * dé la API o, si no vienen (los itinerarios del catálogo), los que mide su
 * geometría. Solo la de OSRM es una carretera; `arcStopIds` son las llegadas
 * que el visor dibuja como arco aunque la tengan.
 */
export function roadMeters(geometry: TripGeometry, arcStopIds: ReadonlySet<string>): Record<string, number> {
  const meters: Record<string, number> = {};
  for (const { properties, geometry: line } of geometry.features) {
    const { stopId, source, distanceM } = properties;
    if (distanceM != null) meters[stopId] = distanceM;
    else if (source === 'OSRM' && !arcStopIds.has(stopId) && line.coordinates.length > 1) {
      meters[stopId] = lineMeters(line.coordinates);
    }
  }
  return meters;
}
