import { parseProblem, problemMessage } from '@/lib/problem';
import { patchFailure, type TripDetails, type TripPatch } from '@/lib/tripPatch';

export type TripPatchResult =
  | { kind: 'saved'; trip: TripDetails; version: string }
  /** 412: otra versión del viaje desde que se leyó la nuestra. */
  | { kind: 'conflict' }
  | { kind: 'invalid'; fields: Record<string, string>; message: string | null }
  | { kind: 'unverified' }
  | { kind: 'failed'; message: string };

export type TripLoadResult = { kind: 'loaded'; trip: TripDetails; version: string } | { kind: 'failed'; message: string };

/** El acceso a los datos del viaje; el store lo recibe en cada acción para probarlo sin red. */
export interface TripApi {
  patch: (patch: TripPatch, version: string) => Promise<TripPatchResult>;
  load: () => Promise<TripLoadResult>;
}

export type TripSaveStatus = 'idle' | 'saving' | 'saved' | 'conflict' | 'invalid' | 'unverified' | 'failed';

/** El resultado que la vista usa para rehacer su formulario: el viaje guardado o el que había en el servidor. */
export interface TripSaveOutcome {
  kind: 'saved' | 'conflict';
  trip: TripDetails;
}

export interface TripResponse {
  status: number;
  data: TripDetails | undefined;
  error: unknown;
  etag: string | null;
}

/** Interpreta la respuesta del PATCH. */
export function tripPatchResult({ status, data, error, etag }: TripResponse): TripPatchResult {
  if (data !== undefined) return { kind: 'saved', trip: data, version: etag ?? `"${data.version}"` };
  const failure = patchFailure(status, error);
  if (failure.kind === 'conflict') return { kind: 'conflict' };
  if (failure.kind === 'invalid' || failure.kind === 'unverified') return failure;
  return { kind: 'failed', message: failure.message };
}

/** Interpreta la respuesta del GET del viaje. */
export function tripLoadResult({ status, data, error, etag }: TripResponse): TripLoadResult {
  if (data !== undefined) return { kind: 'loaded', trip: data, version: etag ?? `"${data.version}"` };
  return { kind: 'failed', message: problemMessage(parseProblem(error), `No se ha podido leer el viaje (${status}).`) };
}
