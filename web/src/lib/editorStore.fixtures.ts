import { createEditorStore, type EditorServices, type EditorStore } from '@/lib/editorStore';
import type { Leg } from '@/lib/distances';
import type { DraftStop, IdGenerator, ItineraryDocument, ItineraryInput } from '@/lib/editor';
import type { LoadResult, PutResult } from '@/lib/itinerarySave';
import type { TripDetails, TripPatch } from '@/lib/tripPatch';
import type { TripLoadResult, TripPatchResult } from '@/lib/tripSave';
import type { RestoreResult } from '@/lib/tripBackup';

/** Datos y un servidor simulado para los tests del store del editor. */

export function stop(id: string, extra: Partial<DraftStop> = {}): DraftStop {
  return {
    id,
    slug: id,
    name: id.toUpperCase(),
    title: id.toUpperCase(),
    country: 'IS',
    coords: [-20, 64],
    dayStart: 1,
    dayEnd: null,
    body: '',
    arrivalMode: 'car',
    arrivalVia: [],
    photos: [],
    ...extra,
  };
}

export const DOC: ItineraryDocument = {
  chapters: [
    { id: 'norte', title: 'Norte', subtitle: null, color: '#c2410c', stops: [stop('a', { arrivalMode: null }), stop('b')] },
    { id: 'sur', title: 'Sur', subtitle: null, color: '#0f766e', stops: [stop('c'), stop('d')] },
  ],
};

export const TRIP = { id: 't', title: 'Islandia', description: null, visibility: 'PRIVATE', startDate: null, version: 1 } as TripDetails;

export function sequence(...values: string[]): IdGenerator {
  let i = 0;
  return () => values[i++] ?? `id-${i}`;
}

export function order(store: EditorStore): string[][] {
  return store.getState().draft.chapters.map((chapter) => chapter.stops.map((s) => s.id));
}

/** La respuesta del servidor a un cuerpo: los capítulos sin id reciben uno. */
export function savedFrom(input: ItineraryInput): ItineraryDocument {
  return { chapters: input.chapters.map(({ id, ...chapter }, i) => ({ ...chapter, subtitle: chapter.subtitle ?? null, id: id ?? `srv-${i}` })) };
}

interface Pending<Body, Result> {
  body: Body;
  version: string;
  resolve: (result: Result) => void;
  reject: (error: Error) => void;
}

/** Cada escritura espera a que el test la resuelva, para poder editar con ella en vuelo. */
export function fakeServer() {
  const puts: Pending<ItineraryInput, PutResult>[] = [];
  const patches: Pending<TripPatch, TripPatchResult>[] = [];
  const restores: { version: string; resolve: (result: RestoreResult) => void; reject: (error: Error) => void }[] = [];
  const current: { route: LoadResult; trip: TripLoadResult; legs: Record<string, Leg> | null; legsReads: number; backup: string | null } = {
    backup: null,
    route: { kind: 'loaded', document: DOC, version: '"v9"' },
    trip: { kind: 'loaded', trip: TRIP, version: '"v9"' },
    legs: null,
    legsReads: 0,
  };
  const services: EditorServices = {
    itinerary: {
      put: (body, version) => new Promise((resolve, reject) => puts.push({ body, version, resolve, reject })),
      load: () => Promise.resolve(current.route),
    },
    trip: {
      patch: (body, version) => new Promise((resolve, reject) => patches.push({ body, version, resolve, reject })),
      load: () => Promise.resolve(current.trip),
    },
    backup: {
      find: () => Promise.resolve(current.backup),
      restore: (version) => new Promise((resolve, reject) => restores.push({ version, resolve, reject })),
    },
    legs: () => {
      current.legsReads += 1;
      return Promise.resolve(current.legs);
    },
  };
  return { services, puts, patches, restores, current };
}

export function last<T>(items: readonly T[]): T {
  const item = items.at(-1);
  if (item === undefined) throw new Error('No se ha enviado nada.');
  return item;
}

/** Un store que guarda contra `fakeServer`. */
export function savingStore(doc: ItineraryDocument = DOC, legs: Record<string, Leg> = {}) {
  const server = fakeServer();
  const store = createEditorStore(doc, '"v1"', sequence('n1', 'n2', 'n3'), legs, TRIP, server.services);
  return { store, ...server };
}
