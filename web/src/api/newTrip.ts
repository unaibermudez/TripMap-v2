import { api } from '@/api/client';
import { createNewTripStore } from '@/lib/newTrip';
import { isTripLimit, parseProblem, problemMessage } from '@/lib/problem';

/** «Nuevo viaje» sobre la API real. Un solo store: todos los botones comparten la petición en curso. */
export const useNewTrip = createNewTripStore({
  list: async (page) => {
    const { data, error } = await api.GET('/api/v1/trips', { params: { query: { page, size: 100 } } });
    return data === undefined
      ? { kind: 'failed', message: problemMessage(parseProblem(error), 'No se ha podido crear el viaje.') }
      : { kind: 'ok', items: data.items, totalItems: data.totalItems, size: data.size };
  },
  create: async (title) => {
    const { data, error } = await api.POST('/api/v1/trips', { body: { title, visibility: 'PRIVATE' } });
    return data === undefined
      ? { kind: 'failed', message: problemMessage(parseProblem(error), 'No se ha podido crear el viaje.'), tripLimit: isTripLimit(error) }
      : { kind: 'ok', id: data.id };
  },
});
