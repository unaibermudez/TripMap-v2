import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { DEBOUNCE_MS, RESULT_LIMIT, searchableQuery, searchErrorMessage } from '@/lib/placeSearch';

export type PlaceResult = components['schemas']['GeocodeResult'];

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; results: PlaceResult[] }
  | { status: 'error'; message: string };

/**
 * Búsqueda de lugares con debounce. Cada pulsación cancela el temporizador y la
 * petición anteriores, así que una respuesta lenta nunca pisa a una más nueva.
 */
export function usePlaceSearch() {
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controller = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    controller.current?.abort();
    controller.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const run = useCallback(async (query: string) => {
    const abort = new AbortController();
    controller.current = abort;
    try {
      const { data, response } = await api.GET('/api/v1/geocode', {
        params: { query: { q: query, limit: String(RESULT_LIMIT) } },
        signal: abort.signal,
      });
      if (abort.signal.aborted) return;
      setState(data === undefined ? { status: 'error', message: searchErrorMessage(response.status) } : { status: 'done', results: data });
    } catch {
      // Una petición cancelada no es un fallo; cualquier otra (red caída) se trata como 503.
      if (!abort.signal.aborted) setState({ status: 'error', message: searchErrorMessage(null) });
    }
  }, []);

  const search = useCallback(
    (text: string) => {
      cancel();
      const query = searchableQuery(text);
      if (query === null) {
        setState({ status: 'idle' });
        return;
      }
      setState({ status: 'loading' });
      timer.current = setTimeout(() => void run(query), DEBOUNCE_MS);
    },
    [cancel, run],
  );

  const reset = useCallback(() => {
    cancel();
    setState({ status: 'idle' });
  }, [cancel]);

  return { state, search, reset };
}
