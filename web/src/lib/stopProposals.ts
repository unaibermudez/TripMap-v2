import type { components } from '@/api/schema';
import { formatDateRange } from '@/lib/dates';
import { fromDocument, type Draft, type ItineraryDocument } from '@/lib/editor';
import { formatCoords } from '@/lib/format';
import { parseProblem, problemMessage, problemViolations, type Violation } from '@/lib/problem';

export type StopProposal = components['schemas']['StopProposal'];
export type StopProposalBatch = components['schemas']['StopProposalBatch'];

/** El máximo de fotos por parada: lo que entra al aceptar. */
export const PHOTO_LIMIT = 50;

const NETWORK_ERROR = 'No se ha podido conectar con el servidor. Inténtalo de nuevo.';
const STALE = 'Esa propuesta ya no está disponible. Hemos actualizado la lista.';

export type BatchResult = { kind: 'loaded'; batch: StopProposalBatch } | { kind: 'none' } | { kind: 'failed'; message: string };
export type RequestResult = { kind: 'requested'; batch: StopProposalBatch } | { kind: 'failed'; message: string };
export type AcceptResult =
  | { kind: 'accepted'; document: ItineraryDocument; version: string; stopId: string }
  /** 412: el itinerario guardado ya no es el que tenemos. */
  | { kind: 'conflict' }
  /** 409 o 404: la propuesta ya está decidida o ya no existe. */
  | { kind: 'stale'; message: string }
  /** 422: errores con su JSON Pointer sobre el cuerpo de corrección. */
  | { kind: 'invalid'; errors: Violation[]; message: string }
  | { kind: 'failed'; message: string };
export type DiscardResult = { kind: 'discarded' } | { kind: 'stale'; message: string } | { kind: 'failed'; message: string };

/** Lo que se corrige al aceptar; todo es opcional. */
export interface Correction {
  name?: string;
  country?: string;
  chapterId?: string;
  dayStart?: number;
  dayEnd?: number;
  /** Van juntas: el punto movido en el mapa. */
  lat?: number;
  lng?: number;
}

/** El acceso a las propuestas de un viaje; el store lo recibe en cada acción para probarlo sin red. */
export interface ProposalsApi {
  load: () => Promise<BatchResult>;
  request: () => Promise<RequestResult>;
  accept: (proposalId: string, ifMatch: string, correction?: Correction) => Promise<AcceptResult>;
  discard: (proposalId: string) => Promise<DiscardResult>;
}

export interface HttpResult<T> {
  status: number;
  data: T | undefined;
  error: unknown;
  etag?: string | null;
}

export function batchResult({ status, data }: HttpResult<StopProposalBatch>): BatchResult {
  if (data !== undefined) return { kind: 'loaded', batch: data };
  if (status === 404) return { kind: 'none' };
  return { kind: 'failed', message: 'No se han podido leer las propuestas. Inténtalo de nuevo.' };
}

export function requestResult({ status, data, error }: HttpResult<StopProposalBatch>): RequestResult {
  if (data !== undefined) return { kind: 'requested', batch: data };
  const fallback = status === 403 ? 'No tienes permiso para editar este viaje.' : 'No se ha podido iniciar el análisis. Inténtalo de nuevo.';
  return { kind: 'failed', message: status >= 500 ? fallback : problemMessage(parseProblem(error), fallback) };
}

export function acceptResult({ status, data, error, etag }: HttpResult<components['schemas']['AcceptedStopProposal']>): AcceptResult {
  // Sin ETag no hay versión con la que seguir editando: se trata como fallo.
  if (data !== undefined && etag !== null && etag !== undefined) {
    return { kind: 'accepted', document: data.itinerary, version: etag, stopId: data.stopId };
  }
  if (status === 412) return { kind: 'conflict' };
  if (status === 409 || status === 404) return { kind: 'stale', message: STALE };
  const problem = parseProblem(error);
  if (status === 422) {
    return { kind: 'invalid', errors: problemViolations(error), message: problemMessage(problem, 'La parada no cumple las reglas del viaje.') };
  }
  return { kind: 'failed', message: status >= 500 || status === 428 ? 'No se ha podido aceptar la propuesta. Inténtalo de nuevo.' : problemMessage(problem, 'No se ha podido aceptar la propuesta.') };
}

export function discardResult({ status, error }: HttpResult<never>): DiscardResult {
  if (status === 204) return { kind: 'discarded' };
  if (status === 409 || status === 404) return { kind: 'stale', message: STALE };
  return { kind: 'failed', message: status >= 500 ? 'No se ha podido descartar la propuesta.' : problemMessage(parseProblem(error), 'No se ha podido descartar la propuesta.') };
}

export const proposalNetworkError = NETWORK_ERROR;

/** Las propuestas por decidir, en el orden del servidor (cronológico). */
export function pendingProposals(batch: StopProposalBatch | null): StopProposal[] {
  return batch === null ? [] : batch.proposals.filter((proposal) => proposal.status === 'PENDING' && proposal.photoIds.length > 0);
}

/** Cuántas fotos entran en la parada y cuántas se quedan sin usar; `null` si caben todas. */
export function overLimit(photoCount: number): { placed: number; left: number } | null {
  return photoCount > PHOTO_LIMIT ? { placed: PHOTO_LIMIT, left: photoCount - PHOTO_LIMIT } : null;
}

/** «Solo entran 50 fotos en la parada; las otras 13 se quedan sin usar.» */
export function overLimitText(photoCount: number): string | null {
  const over = overLimit(photoCount);
  return over === null ? null : `Solo entran ${over.placed} fotos en la parada; las otras ${over.left} se quedan sin usar.`;
}

const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;

/** La fecha y la hora de cámara, sin zona: se parten a mano, como en `dates.ts`, para no correrlas de día. */
function splitLocal(value: string | null | undefined): { date: string; time: string } | null {
  const match = value === null || value === undefined ? null : LOCAL_TIME.exec(value);
  return match?.[1] === undefined || match[2] === undefined ? null : { date: match[1], time: match[2] };
}

/** «14 jun 2027 · 09:40–11:05»; sin horas de cámara, cadena vacía. */
export function whenLabel(firstTakenAt: string | null | undefined, lastTakenAt: string | null | undefined): string {
  const first = splitLocal(firstTakenAt);
  if (first === null) return '';
  const last = splitLocal(lastTakenAt) ?? first;
  const days = formatDateRange(first.date, last.date);
  return `${days} · ${first.time}–${last.time}`;
}

export interface ProposalCard {
  id: string;
  name: string;
  photoCount: number;
  /** La miniatura de la primera foto. */
  thumb: string;
  when: string;
  where: string;
  /** El nombre propuesto tal cual, vacío si no se encontró. */
  nameValue: string;
  /** El país propuesto (ISO 3166-1 alfa-2), vacío si no se encontró. */
  countryValue: string;
  /** El aviso de más de 50 fotos, o `null`. */
  limitNotice: string | null;
  /** Se ha movido su punto en el mapa. */
  moved: boolean;
}

export function proposalCard(proposal: StopProposal, moved?: readonly [number, number]): ProposalCard {
  const first = proposal.photoIds[0];
  const name = proposal.name?.trim();
  return {
    id: proposal.id,
    name: name === undefined || name === '' ? 'Lugar sin nombre' : name,
    nameValue: name ?? '',
    countryValue: proposal.country?.trim().toUpperCase() ?? '',
    photoCount: proposal.photoIds.length,
    thumb: first === undefined ? '' : `/media/${first}/thumb`,
    when: whenLabel(proposal.firstTakenAt, proposal.lastTakenAt),
    where: formatCoords(moved === undefined ? [proposal.lng, proposal.lat] : [moved[0], moved[1]]),
    moved: moved !== undefined,
    limitNotice: overLimitText(proposal.photoIds.length),
  };
}

/** Lo que escribe quien corrige: todo en texto, como lo da el formulario. */
export interface CorrectionForm {
  name: string;
  /** Vacío: el servidor usa el de la propuesta o el de la parada anterior. */
  country: string;
  /** Vacío: el último capítulo, que es lo que hace el servidor sin indicarlo. */
  chapterId: string;
  dayStart: string;
  dayEnd: string;
}

export function emptyCorrection(nameValue: string, countryValue = ''): CorrectionForm {
  return { name: nameValue, country: countryValue, chapterId: '', dayStart: '', dayEnd: '' };
}

/** Solo viaja lo que se ha cambiado o rellenado: el resto lo decide el servidor. Los días, enteros. */
export function buildCorrection(form: CorrectionForm, nameValue: string, countryValue = ''): Correction {
  const correction: Correction = {};
  const name = form.name.trim();
  if (name !== '' && name !== nameValue) correction.name = name;
  const country = form.country.trim().toUpperCase();
  if (country !== '' && country !== countryValue) correction.country = country;
  if (form.chapterId !== '') correction.chapterId = form.chapterId;
  if (/^\d+$/.test(form.dayStart)) correction.dayStart = Number(form.dayStart);
  if (/^\d+$/.test(form.dayEnd)) correction.dayEnd = Number(form.dayEnd);
  return correction;
}

/** «148 fotos agrupadas por lugar y hora.» más lo que se queda fuera. */
export function batchSummary(batch: StopProposalBatch): string {
  const parts: string[] = [];
  if (batch.photosWithoutGps > 0) parts.push(`${batch.photosWithoutGps} sin ubicación`);
  if (batch.photosNoise > 0) parts.push(`${batch.photosNoise} sueltas`);
  return parts.length === 0 ? '' : `Quedan fuera ${parts.join(' y ')}.`;
}

/**
 * La parada que el servidor ha creado, metida en un borrador que se ha seguido
 * editando mientras el aceptar estaba en vuelo: sin ella, el siguiente guardado
 * la borraría. Va en su capítulo y su posición; si el capítulo ya no está en el
 * borrador, se añade tal como lo guardó el servidor. Si ha quedado la primera
 * del viaje, la que seguía recibe la llegada que el servidor le asignó.
 */
export function withAcceptedStop(current: Draft, saved: ItineraryDocument, stopId: string): Draft {
  const savedChapters = fromDocument(saved).chapters;
  const chapter = savedChapters.find((candidate) => candidate.stops.some((stop) => stop.id === stopId));
  if (chapter === undefined || current.chapters.some((candidate) => candidate.stops.some((stop) => stop.id === stopId))) return current;
  const index = chapter.stops.findIndex((stop) => stop.id === stopId);
  const added = chapter.stops[index];
  if (added === undefined) return current;
  const next = chapter.stops[index + 1];
  if (!current.chapters.some((candidate) => candidate.id === chapter.id)) {
    const local = current.chapters.at(-1);
    // El servidor ha creado el primer capítulo para esta parada y en el borrador ya hay uno sin guardar
    // (el que se crea solo con una parada a medias): son el mismo, no se duplica.
    if (savedChapters.length === 1 && local !== undefined && current.chapters.every((candidate) => candidate.isNew)) {
      return { chapters: [...current.chapters.slice(0, -1), intoLocalChapter(local, chapter.id, added)] };
    }
    return { chapters: [...current.chapters, chapter] };
  }
  return {
    chapters: current.chapters.map((candidate) => {
      if (candidate.id !== chapter.id) return candidate;
      const stops = candidate.stops.map((stop) =>
        next !== undefined && stop.id === next.id && stop.arrivalMode === null ? { ...stop, arrivalMode: next.arrivalMode } : stop,
      );
      stops.splice(Math.min(index, stops.length), 0, added);
      return { ...candidate, stops };
    }),
  };
}

/** El capítulo local pasa a ser el guardado, con su título y sus paradas a medias, y la nueva en su día. */
function intoLocalChapter(local: Draft['chapters'][number], id: string, added: Draft['chapters'][number]['stops'][number]) {
  const later = local.stops.findIndex((stop) => stop.dayStart >= added.dayStart);
  const stops = local.stops.slice();
  stops.splice(later === -1 ? stops.length : later, 0, added);
  return {
    ...local,
    id,
    isNew: false,
    // La primera del viaje no tiene llegada; las demás, sí.
    stops: stops.map((stop, index) => (index > 0 && stop.arrivalMode === null ? { ...stop, arrivalMode: 'car' as const } : stop)),
  };
}

/** La lista con una propuesta ya decidida, sin pedirla otra vez. */
export function withStatus(batch: StopProposalBatch, proposalId: string, status: StopProposal['status']): StopProposalBatch {
  return { ...batch, proposals: batch.proposals.map((proposal) => (proposal.id === proposalId ? { ...proposal, status } : proposal)) };
}

/** Los errores de un 422 repartidos: por campo del formulario de corrección y el resto como mensajes de la tarjeta. */
export interface ProposalErrors {
  fields: Partial<Record<'name' | 'country' | 'chapterId' | 'dayStart' | 'dayEnd', string>>;
  general: string[];
}

const FIELD_POINTERS: Record<string, keyof ProposalErrors['fields']> = {
  '/name': 'name',
  '/country': 'country',
  '/chapterId': 'chapterId',
  '/dayStart': 'dayStart',
  '/dayEnd': 'dayEnd',
};

export function proposalErrors(violations: readonly Violation[], fallback: string): ProposalErrors {
  const result: ProposalErrors = { fields: {}, general: [] };
  for (const { pointer, message } of violations) {
    const field = FIELD_POINTERS[pointer];
    if (field !== undefined) result.fields[field] ??= message;
    else if (!result.general.includes(message)) result.general.push(message);
  }
  if (violations.length === 0) result.general.push(fallback);
  return result;
}

/** Lo que queda dicho cuando una acción en bloque se para a medias; `null` si se hizo todo. */
export function bulkNotice(action: 'accept' | 'discard', done: number, total: number): string | null {
  if (done >= total) return null;
  const verb = action === 'accept' ? 'aceptado' : 'descartado';
  const rest = total - done;
  return `Se han ${verb} ${done} de ${total} propuestas. ${rest === 1 ? 'Queda 1 por revisar' : `Quedan ${rest} por revisar`}.`;
}

export function acceptAllLabel(count: number): string {
  return `Aceptar las ${count}`;
}
