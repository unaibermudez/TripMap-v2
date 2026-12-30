import type { EditorError, ItineraryDocument, ItineraryInput } from '@/lib/editor';
import { parseProblem, problemMessage, problemViolations } from '@/lib/problem';
import { retryHint, type RetryHint } from '@/lib/retryHint';

/** Un itinerario leído del servidor con su ETag. */
export interface VersionedDocument {
  document: ItineraryDocument;
  version: string;
}

export type PutResult =
  | ({ kind: 'saved' } & VersionedDocument)
  /** 412: alguien ha guardado otra versión desde que se leyó la nuestra. */
  | { kind: 'conflict' }
  /** 422: errores con su JSON Pointer sobre el cuerpo enviado. */
  | { kind: 'invalid'; errors: EditorError[]; message: string }
  /** Con `retry` es un fallo pasajero y se puede repetir; sin él, enviar lo mismo volvería a fallar. */
  /** `unknown`: no se sabe si el servidor ha llegado a guardar. */
  | { kind: 'failed'; message: string; retry?: RetryHint | undefined; unknown?: boolean };

export type LoadResult = ({ kind: 'loaded' } & VersionedDocument) | { kind: 'failed'; message: string };

/** El acceso al itinerario de un viaje. El store lo recibe al crearse para poder probarlo sin red. */
export interface ItineraryApi {
  put: (input: ItineraryInput, version: string) => Promise<PutResult>;
  load: () => Promise<LoadResult>;
}

/** Cuánto se espera la respuesta de un guardado antes de darlo por fallo de red. */
export const SAVE_TIMEOUT_MS = 15_000;

/** Un error del servidor, o un éxito que no se entiende: puede que haya guardado. */
export function unknownOutcome(status: number): boolean {
  return status >= 500 || (status >= 200 && status < 300);
}

export const NETWORK_ERROR = 'No se ha podido conectar con el servidor. Inténtalo de nuevo.';
const SAVE_ERROR = 'No se ha podido guardar la ruta. Inténtalo de nuevo.';
const LOAD_ERROR = 'No se ha podido leer la versión guardada. Inténtalo de nuevo.';

/** Una respuesta HTTP ya leída, sin depender de `fetch`. */
export interface ApiResponse {
  status: number;
  data: ItineraryDocument | undefined;
  error: unknown;
  etag: string | null;
  retryAfter?: string | null;
}

/**
 * Interpreta la respuesta del PUT. Un 428 (falta `If-Match`) no debería pasar
 * nunca, porque el editor siempre lo envía: se trata como un error más.
 */
export function putResult({ status, data, error, etag, retryAfter = null }: ApiResponse): PutResult {
  if (data !== undefined && etag !== null) return { kind: 'saved', document: data, version: etag };
  if (status === 412) return { kind: 'conflict' };
  const problem = parseProblem(error);
  if (status === 422) {
    return { kind: 'invalid', errors: problemViolations(error), message: problemMessage(problem, 'El viaje no cumple las reglas del servidor.') };
  }
  if (status === 403) return { kind: 'failed', message: 'No tienes permiso para editar este viaje.' };
  if (status === 413) return { kind: 'failed', message: 'La ruta es demasiado grande para guardarla.' };
  const failed = { kind: 'failed' as const, message: status >= 500 ? SAVE_ERROR : problemMessage(problem, SAVE_ERROR), retry: retryHint(status, retryAfter) };
  return unknownOutcome(status) ? { ...failed, unknown: true } : failed;
}

/** Interpreta la respuesta del GET del itinerario. */
export function loadResult({ data, etag }: ApiResponse): LoadResult {
  if (data !== undefined && etag !== null) return { kind: 'loaded', document: data, version: etag };
  return { kind: 'failed', message: LOAD_ERROR };
}

/** Cómo está el guardado, aparte de si hay uno en vuelo; `failed`, el último no ha entrado. */
export type SaveStatus = 'idle' | 'reloading' | 'conflict' | 'failed';

/** Lo que dice la cabecera del guardado. */
export type SaveState = 'saving' | 'reloading' | 'saved' | 'incomplete' | 'failed' | 'conflict';

const SAVE_LABELS: Record<SaveState, string> = {
  saving: 'Guardando',
  reloading: 'Recargando',
  saved: 'Guardado',
  incomplete: 'Falta algo por completar',
  failed: 'Sin guardar. Reintentar',
  conflict: 'Sin guardar',
};

export function saveLabel(state: SaveState): string {
  return SAVE_LABELS[state];
}

/** La frase de un estado en el que hay algo que hacer, partida antes de su última palabra, que es el verbo. */
export function splitSaveAction(label: string): [lead: string, verb: string] {
  const cut = label.lastIndexOf(' ') + 1;
  return [label.slice(0, cut), label.slice(cut)];
}
