import { api } from '@/api/client';
import { parseProblem, problemMessage } from '@/lib/problem';
import type { CreatedShareLink, ShareExpiry, ShareLink } from '@/lib/shareLinks';

export type ShareResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

/** Los enlaces compartidos de un viaje sobre la API real. Los fallos de red no se propagan: son un mensaje. */
export interface ShareLinksApi {
  list: () => Promise<ShareResult<ShareLink[]>>;
  create: (expiry: ShareExpiry) => Promise<ShareResult<CreatedShareLink>>;
  revoke: (linkId: string) => Promise<ShareResult<null>>;
}

const NETWORK = 'No se ha podido conectar. Inténtalo de nuevo.';

function failure(status: number, error: unknown, fallback: string): { ok: false; status: number; message: string } {
  return { ok: false, status, message: problemMessage(parseProblem(error), fallback) };
}

export function shareLinksApi(tripId: string): ShareLinksApi {
  const path = { id: tripId };
  return {
    list: async () => {
      try {
        const { data, error, response } = await api.GET('/api/v1/trips/{id}/share-links', { params: { path } });
        return data === undefined ? failure(response.status, error, 'No se han podido leer los enlaces.') : { ok: true, data };
      } catch {
        return { ok: false, status: 0, message: NETWORK };
      }
    },
    create: async (expiry) => {
      try {
        const { data, error, response } = await api.POST('/api/v1/trips/{id}/share-links', { params: { path }, body: { expiry } });
        return data === undefined ? failure(response.status, error, 'No se ha podido crear el enlace.') : { ok: true, data };
      } catch {
        return { ok: false, status: 0, message: NETWORK };
      }
    },
    revoke: async (linkId) => {
      try {
        const { error, response } = await api.DELETE('/api/v1/trips/{id}/share-links/{linkId}', { params: { path: { ...path, linkId } } });
        return response.ok ? { ok: true, data: null } : failure(response.status, error, 'No se ha podido revocar el enlace.');
      } catch {
        return { ok: false, status: 0, message: NETWORK };
      }
    },
  };
}
