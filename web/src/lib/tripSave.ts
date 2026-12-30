import { unknownOutcome } from '@/lib/itinerarySave';
import { parseProblem, problemMessage } from '@/lib/problem';
import { retryHint, type RetryHint } from '@/lib/retryHint';
import { patchFailure, type TripDetails, type TripPatch } from '@/lib/tripPatch';

export type TripPatchResult =
  | { kind: 'saved'; trip: TripDetails; version: string }
  /** 412: otra versión del viaje desde que se leyó la nuestra. */
  | { kind: 'conflict' }
  | { kind: 'invalid'; fields: Record<string, string>; message: string | null }
  | { kind: 'unverified' }
  /** `unknown`: no se sabe si el servidor ha llegado a guardar. */
  | { kind: 'failed'; message: string; retry?: RetryHint | undefined; unknown?: boolean };

export type TripLoadResult = { kind: 'loaded'; trip: TripDetails; version: string } | { kind: 'failed'; message: string };

/** El acceso a los datos del viaje; el store lo recibe al crearse para probarlo sin red. */
export interface TripApi {
  patch: (patch: TripPatch, version: string) => Promise<TripPatchResult>;
  load: () => Promise<TripLoadResult>;
}

export type TripSaveStatus = 'idle' | 'saving' | 'unverified' | 'failed';

export interface TripResponse {
  status: number;
  data: TripDetails | undefined;
  error: unknown;
  etag: string | null;
  retryAfter?: string | null;
}

/** Interpreta la respuesta del PATCH. */
export function tripPatchResult({ status, data, error, etag, retryAfter = null }: TripResponse): TripPatchResult {
  if (data !== undefined) return { kind: 'saved', trip: data, version: etag ?? `"${data.version}"` };
  const failure = patchFailure(status, error);
  if (failure.kind === 'conflict') return { kind: 'conflict' };
  if (failure.kind === 'invalid' || failure.kind === 'unverified') return failure;
  const failed = { kind: 'failed' as const, message: failure.message, retry: retryHint(status, retryAfter) };
  return unknownOutcome(status) ? { ...failed, unknown: true } : failed;
}

/** Interpreta la respuesta del GET del viaje. */
export function tripLoadResult({ status, data, error, etag }: TripResponse): TripLoadResult {
  if (data !== undefined) return { kind: 'loaded', trip: data, version: etag ?? `"${data.version}"` };
  return { kind: 'failed', message: problemMessage(parseProblem(error), `No se ha podido leer el viaje (${status}).`) };
}
