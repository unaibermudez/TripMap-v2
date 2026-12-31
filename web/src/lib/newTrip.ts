import { create } from 'zustand';
import type { components } from '@/api/schema';
import { NETWORK_ERROR } from '@/lib/itinerarySave';

type TripSummary = components['schemas']['TripSummary'];

/** Con este título nace un viaje; el editor lo enseña como un campo vacío. El servidor conoce el mismo. */
export const DEFAULT_TRIP_TITLE = 'Viaje sin título';

/** Un viaje en el que nadie ha tocado nada: no se enseña en «Mis viajes» y «Nuevo viaje» lo reutiliza. */
export function isUntouched({ title, stopCount, version }: Pick<TripSummary, 'title' | 'stopCount' | 'version'>): boolean {
  return title === DEFAULT_TRIP_TITLE && stopCount === 0 && version === 0;
}

export type NewTripResult = { kind: 'ok'; id: string } | { kind: 'failed'; message: string; tripLimit?: boolean };

export interface NewTripApi {
  list: (page: number) => Promise<{ kind: 'ok'; items: Pick<TripSummary, 'id' | 'title' | 'stopCount' | 'version'>[]; totalItems: number; size: number } | { kind: 'failed'; message: string }>;
  create: (title: string) => Promise<NewTripResult>;
}

/** El viaje sin estrenar que haya, en la página que sea; si no hay ninguno, uno nuevo. */
export async function findOrCreateTrip(api: NewTripApi): Promise<NewTripResult> {
  try {
    for (let page = 0; ; page++) {
      const list = await api.list(page);
      // Sin saber si ya hay uno, no se crea otro.
      if (list.kind === 'failed') return list;
      const found = list.items.find(isUntouched);
      if (found !== undefined) return { kind: 'ok', id: found.id };
      if (list.items.length === 0 || (page + 1) * list.size >= list.totalItems) break;
    }
    return await api.create(DEFAULT_TRIP_TITLE);
  } catch {
    return { kind: 'failed', message: NETWORK_ERROR };
  }
}

/**
 * Adónde lleva «Nuevo viaje». Si el viaje que toca es el que ya se está viendo (uno sin estrenar),
 * cambiar de pantalla casi no se notaría: se pide el foco en el buscador de sitios.
 */
export function newTripTarget(id: string, pathname: string): { to: string; state: { focusSearch: true } | null } {
  return { to: `/mis-viajes/${id}/editar`, state: pathname.startsWith(`/mis-viajes/${id}/`) ? { focusSearch: true } : null };
}

/** El editor se ha abierto pidiendo el foco en el buscador. `state` es el de la navegación: puede ser cualquier cosa. */
export const wantsSearchFocus = (state: unknown): boolean => typeof state === 'object' && state !== null && 'focusSearch' in state && state.focusSearch === true;

/** Dónde se ha pulsado, para explicar allí el fallo: en los botones de la página o en la cabecera. */
export type NewTripOrigin = 'page' | 'header';

export interface NewTripState {
  busy: boolean;
  failure: { message: string; origin: NewTripOrigin; tripLimit?: boolean } | null;
  /** El id del viaje que abrir, o `null` si no ha podido ser. Pulsar dos veces es una sola petición. */
  open: (origin: NewTripOrigin) => Promise<string | null>;
  clear: () => void;
}

export function createNewTripStore(api: NewTripApi) {
  let inFlight: Promise<string | null> | null = null;
  return create<NewTripState>()((set) => ({
    busy: false,
    failure: null,
    open: (origin) => {
      inFlight ??= (async () => {
        set({ busy: true, failure: null });
        const result = await findOrCreateTrip(api);
        inFlight = null;
        set({ busy: false, failure: result.kind === 'failed' ? { message: result.message, origin, tripLimit: result.tripLimit } : null });
        return result.kind === 'ok' ? result.id : null;
      })();
      return inFlight;
    },
    clear: () => set({ failure: null }),
  }));
}
