import { api } from '@/api/client';
import { SAVE_TIMEOUT_MS } from '@/lib/itinerarySave';
import { restoreResult, type TripBackupApi } from '@/lib/tripBackup';

/** La copia previa de un viaje sobre la API real. Los fallos de red se propagan. */
export function backupApi(tripId: string): TripBackupApi {
  const path = { id: tripId };
  return {
    find: async () => {
      const { data, response } = await api.GET('/api/v1/trips/{id}/backup', { params: { path } });
      if (data === undefined) throw new Error(`La API respondió ${response.status}.`);
      return data.savedAt ?? null;
    },
    restore: async (version) => {
      const { data, error, response } = await api.POST('/api/v1/trips/{id}/backup/restore', {
        params: { path, header: { 'If-Match': version } },
        signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
      });
      return restoreResult({ status: response.status, data, error });
    },
  };
}
