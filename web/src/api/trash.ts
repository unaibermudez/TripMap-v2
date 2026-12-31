import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { NETWORK_ERROR } from '@/lib/itinerarySave';
import { parseProblem, problemMessage } from '@/lib/problem';

export type Trash = components['schemas']['Trash'];
export type TrashedTrip = components['schemas']['TrashedTrip'];

/** `gone`: ya no estaba en la papelera (otra pestaña, o ya borrado del todo). */
export type TrashResult = { kind: 'ok' } | { kind: 'gone'; message: string } | { kind: 'failed'; message: string };

const GONE = 'Ese viaje ya no está en la papelera.';

/** La papelera, o `null` si no se ha podido leer. */
export async function fetchTrash(): Promise<Trash | null> {
  try {
    const { data } = await api.GET('/api/v1/trips/trash');
    return data ?? null;
  } catch {
    return null;
  }
}

async function outcome(request: Promise<{ response: Response; error?: unknown }>, fallback: string): Promise<TrashResult> {
  try {
    const { response, error } = await request;
    if (response.ok) return { kind: 'ok' };
    if (response.status === 404) return { kind: 'gone', message: GONE };
    return { kind: 'failed', message: problemMessage(parseProblem(error), fallback) };
  } catch {
    return { kind: 'failed', message: NETWORK_ERROR };
  }
}

export const restoreTrip = (id: string): Promise<TrashResult> =>
  outcome(api.POST('/api/v1/trips/trash/{id}/restore', { params: { path: { id } } }), 'No se ha podido recuperar el viaje.');

export const purgeTrip = (id: string): Promise<TrashResult> =>
  outcome(api.DELETE('/api/v1/trips/trash/{id}', { params: { path: { id } } }), 'No se ha podido borrar el viaje.');
