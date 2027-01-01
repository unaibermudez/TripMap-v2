import type { components } from '@/api/schema';
import type { CardEntry } from '@/lib/catalog';

export type PublicTrip = components['schemas']['TripCard'];
export type PublicTripPage = components['schemas']['PublicTripPage'];

/** El máximo que admite la API. */
export const PAGE_SIZE = 100;

/**
 * Todos los viajes de un listado: la primera página dice cuántos hay y las demás se piden a la vez.
 * `null` si falla cualquiera: media lista no se distingue de la entera.
 */
export async function fetchAllTrips<T extends { id: string }>(
  fetchPage: (page: number) => Promise<{ items: T[]; totalItems: number } | undefined>,
): Promise<T[] | null> {
  const first = await fetchPage(0);
  if (first === undefined) return null;
  const pages = Math.ceil(first.totalItems / PAGE_SIZE);
  const rest = await Promise.all(Array.from({ length: Math.max(pages - 1, 0) }, (_, i) => fetchPage(i + 1)));
  // Si se publica algo entre una petición y otra, la paginación repite un viaje: cada `id`, una vez.
  const trips = new Map(first.items.map((trip) => [trip.id, trip]));
  for (const page of rest) {
    if (page === undefined) return null;
    for (const trip of page.items) trips.set(trip.id, trip);
  }
  return [...trips.values()];
}


/** El viaje como lo pinta la tarjeta del listado. Sin foto, la tarjeta enseña la zona del punto. */
export const cardEntry = (trip: PublicTrip): CardEntry => ({ ...trip, trace: trip.point === null ? [] : [trip.point] });
