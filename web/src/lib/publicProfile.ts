import type { components } from '@/api/schema';
import { fetchAllTrips } from '@/lib/publicTrips';

export type PublicProfile = components['schemas']['PublicProfile'];

/**
 * El perfil con todos sus viajes, no solo la primera página. `'missing'` si no existe (o no se puede
 * enseñar) y `null` si no se ha podido leer entero.
 */
export async function fetchProfile(
  fetchPage: (page: number) => Promise<{ status: number; data?: PublicProfile | undefined }>,
): Promise<PublicProfile | 'missing' | null> {
  let first: PublicProfile | undefined;
  let missing = false;
  const items = await fetchAllTrips(async (page) => {
    const { status, data } = await fetchPage(page);
    if (status === 404) missing = true;
    if (page === 0) first = data;
    return data?.trips;
  });
  if (missing) return 'missing';
  return items === null || first === undefined ? null : { ...first, trips: { ...first.trips, items } };
}

/** Las cuatro cifras del perfil, cada una con su rótulo en singular o plural. */
export function profileStats({ trips, countries, days, stops }: PublicProfile['stats']): { label: string; value: number }[] {
  const stat = (value: number, one: string, many: string) => ({ label: value === 1 ? one : many, value });
  return [stat(trips, 'Viaje', 'Viajes'), stat(countries, 'País', 'Países'), stat(days, 'Día', 'Días'), stat(stops, 'Parada', 'Paradas')];
}

/** Si puede ser el usuario de alguien. Con otra cosa (una barra codificada, un punto) ni se pregunta a la API. */
export function isPossibleUsername(username: string): boolean {
  return /^[a-z0-9-]+$/i.test(username);
}

/** Dónde caen los viajes que tienen punto, para el mapa del perfil. */
export function profilePoints(trips: readonly { point: number[] | null }[]): number[][] {
  return trips.flatMap(({ point }) => (point === null || point.length < 2 ? [] : [point]));
}
