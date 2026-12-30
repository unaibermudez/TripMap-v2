import { api } from '@/api/client';
import type { SuggestedOrder } from '@/lib/suggestedOrder';
import { legsFromGeometry, type Leg } from '@/lib/distances';
import { loadResult, putResult, SAVE_TIMEOUT_MS, type ItineraryApi } from '@/lib/itinerarySave';

/** El itinerario de un viaje sobre la API real. Los fallos de red se propagan: el store los convierte en error. */
export function itineraryApi(tripId: string): ItineraryApi {
  const path = { id: tripId };
  return {
    put: async (input, version) => {
      const { data, error, response } = await api.PUT('/api/v1/trips/{id}/itinerary', {
        params: { path, header: { 'If-Match': version } },
        body: input,
        signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
      });
      return putResult({ status: response.status, data, error, etag: response.headers.get('ETag'), retryAfter: response.headers.get('Retry-After') });
    },
    load: async () => {
      const { data, error, response } = await api.GET('/api/v1/trips/{id}/itinerary', { params: { path } });
      return loadResult({ status: response.status, data, error, etag: response.headers.get('ETag') });
    },
  };
}

/** Las distancias por carretera del viaje guardado, o `null` si no se han podido leer. */
export async function fetchLegs(tripId: string): Promise<Record<string, Leg> | null> {
  try {
    const { data } = await api.GET('/api/v1/trips/{id}/geometry', { params: { path: { id: tripId } } });
    return data === undefined ? null : legsFromGeometry(data);
  } catch {
    return null;
  }
}

/** El orden sugerido de las paradas de un viaje guardado, o `null` si no se ha podido calcular. */
export async function fetchSuggestedOrder(tripId: string): Promise<SuggestedOrder | null> {
  try {
    const { data } = await api.GET('/api/v1/trips/{id}/suggested-order', { params: { path: { id: tripId } } });
    return data ?? null;
  } catch {
    return null;
  }
}
