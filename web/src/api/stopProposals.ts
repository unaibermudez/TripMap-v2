import { api } from '@/api/client';
import { acceptResult, batchResult, discardResult, requestResult, type Correction, type ProposalsApi } from '@/lib/stopProposals';

/** Las propuestas de parada de un viaje sobre la API real. Los fallos de red se propagan: el store los convierte en error. */
export function proposalsApi(tripId: string): ProposalsApi {
  const path = { id: tripId };
  return {
    load: async () => {
      const { data, error, response } = await api.GET('/api/v1/trips/{id}/stop-proposals', { params: { path } });
      return batchResult({ status: response.status, data, error });
    },
    request: async () => {
      const { data, error, response } = await api.POST('/api/v1/trips/{id}/stop-proposals', { params: { path } });
      return requestResult({ status: response.status, data, error });
    },
    accept: async (proposalId, ifMatch, correction?: Correction) => {
      const { data, error, response } = await api.POST('/api/v1/trips/{id}/stop-proposals/{proposalId}/accept', {
        params: { path: { ...path, proposalId }, header: { 'If-Match': ifMatch } },
        body: correction ?? {},
      });
      return acceptResult({ status: response.status, data, error, etag: response.headers.get('ETag') });
    },
    discard: async (proposalId) => {
      const { error, response } = await api.POST('/api/v1/trips/{id}/stop-proposals/{proposalId}/discard', {
        params: { path: { ...path, proposalId } },
      });
      return discardResult({ status: response.status, data: undefined, error });
    },
  };
}
