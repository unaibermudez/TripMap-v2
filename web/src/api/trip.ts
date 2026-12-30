import { api } from '@/api/client';
import { SAVE_TIMEOUT_MS } from '@/lib/itinerarySave';
import { tripLoadResult, tripPatchResult, type TripApi } from '@/lib/tripSave';

/** Los datos de un viaje sobre la API real. Los fallos de red se propagan: el store los convierte en error. */
export function tripApi(tripId: string): TripApi {
  const path = { id: tripId };
  return {
    patch: async (body, version) => {
      const { data, error, response } = await api.PATCH('/api/v1/trips/{id}', {
        params: { path, header: { 'If-Match': version } },
        body,
        signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
        // El valor por defecto sería application/json; el servidor solo acepta merge patch.
        headers: { 'Content-Type': 'application/merge-patch+json' },
      });
      return tripPatchResult({ status: response.status, data, error, etag: response.headers.get('ETag'), retryAfter: response.headers.get('Retry-After') });
    },
    load: async () => {
      const { data, error, response } = await api.GET('/api/v1/trips/{id}', { params: { path } });
      return tripLoadResult({ status: response.status, data, error, etag: response.headers.get('ETag') });
    },
  };
}
