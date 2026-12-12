import type { components } from '@/api/schema';

export const MIN_QUERY_LENGTH = 2;
export const DEBOUNCE_MS = 400;
export const RESULT_LIMIT = 6;

/** Texto listo para buscar, o `null` si todavía es demasiado corto. */
export function searchableQuery(text: string): string | null {
  const query = text.trim();
  return query.length >= MIN_QUERY_LENGTH ? query : null;
}

/** El mensaje para el usuario según el estado HTTP de una búsqueda fallida. */
export function searchErrorMessage(status: number | null): string {
  if (status === 429) return 'Demasiadas búsquedas; espera un momento';
  if (status === 503 || status === null) return 'El buscador no responde; coloca la parada con un clic en el mapa';
  return 'No se ha podido buscar; prueba de nuevo';
}

export type ListKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/** Opción activa tras una flecha; `-1` es «ninguna». Da la vuelta en los extremos. */
export function nextActiveIndex(current: number, key: ListKey, length: number): number {
  if (length === 0) return -1;
  switch (key) {
    case 'ArrowDown':
      return current >= length - 1 ? 0 : current + 1;
    case 'ArrowUp':
      return current <= 0 ? length - 1 : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
  }
}

/** El código de país de una parada son dos letras mayúsculas; cualquier otra cosa no se copia. */
export function countryCodeOf(country: string | null | undefined): string | null {
  const code = country?.trim().toUpperCase();
  return code !== undefined && /^[A-Z]{2}$/.test(code) ? code : null;
}

export type PlaceResult = components['schemas']['GeocodeResult'];

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; results: PlaceResult[] }
  | { status: 'error'; message: string };

/** Lo que la máquina necesita de fuera: temporizador y red inyectados para probarla sin ellos. */
export interface PlaceSearchDeps {
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** Resuelve con el estado HTTP y los resultados (si los hay); rechaza si la red falla o se cancela. */
  fetchPlaces: (query: string, signal: AbortSignal) => Promise<{ status: number; data: PlaceResult[] | undefined }>;
}

export interface PlaceSearchMachine {
  search: (text: string) => void;
  /** Cancela lo pendiente y vuelve a `idle`. */
  reset: () => void;
  /** Cancela lo pendiente sin notificar; la máquina sigue siendo usable. */
  cancel: () => void;
}

/**
 * Búsqueda de lugares con debounce. Cada pulsación cancela el temporizador y la
 * petición anteriores, así que una respuesta lenta nunca pisa a una más nueva.
 */
export function createPlaceSearch(deps: PlaceSearchDeps, onState: (state: SearchState) => void): PlaceSearchMachine {
  let timer: unknown;
  let controller: AbortController | null = null;

  const cancel = () => {
    deps.clearTimer(timer);
    timer = undefined;
    controller?.abort();
    controller = null;
  };

  const run = async (query: string) => {
    const abort = new AbortController();
    controller = abort;
    try {
      const { status, data } = await deps.fetchPlaces(query, abort.signal);
      if (abort.signal.aborted) return;
      onState(data === undefined ? { status: 'error', message: searchErrorMessage(status) } : { status: 'done', results: data });
    } catch {
      // Una petición cancelada no es un fallo; cualquier otra (red caída) se trata como 503.
      if (!abort.signal.aborted) onState({ status: 'error', message: searchErrorMessage(null) });
    }
  };

  return {
    cancel,
    search: (text) => {
      cancel();
      const query = searchableQuery(text);
      if (query === null) {
        onState({ status: 'idle' });
        return;
      }
      onState({ status: 'loading' });
      timer = deps.setTimer(() => void run(query), DEBOUNCE_MS);
    },
    reset: () => {
      cancel();
      onState({ status: 'idle' });
    },
  };
}
