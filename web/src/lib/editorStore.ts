import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  addChapter,
  addStop,
  fromDocument,
  locateError,
  moveChapter,
  moveStop,
  moveStopToChapter,
  randomId,
  removeChapter,
  removeStop,
  updateChapter,
  updateStop,
  type ChapterPatch,
  type Direction,
  type Draft,
  type EditorError,
  type ErrorLocation,
  type IdGenerator,
  type ItineraryDocument,
  type StopPatch,
} from '@/lib/editor';

/**
 * Un error del servidor ya resuelto contra el borrador. Se guarda por ids, no
 * por índice, para que siga en su campo aunque se reordene el itinerario.
 */
export type ServerError = EditorError & ErrorLocation;

export interface EditorState {
  draft: Draft;
  /** ETag de la versión de la que parte el borrador; va en `If-Match` al guardar. */
  version: string;
  /** Hay cambios sin guardar. */
  dirty: boolean;
  selectedStopId: string | null;
  serverErrors: ServerError[];
  addChapter: () => void;
  removeChapter: (chapterId: string) => void;
  moveChapter: (chapterId: string, direction: Direction) => void;
  updateChapter: (chapterId: string, patch: ChapterPatch) => void;
  /** Añade una parada al final del capítulo y la selecciona. */
  addStop: (chapterId: string) => void;
  removeStop: (stopId: string) => void;
  moveStop: (stopId: string, direction: Direction) => void;
  moveStopToChapter: (stopId: string, chapterId: string) => void;
  updateStop: (stopId: string, patch: StopPatch) => void;
  selectStop: (stopId: string | null) => void;
  /** Los errores de validación de un PUT rechazado, con punteros sobre el borrador actual. */
  setServerErrors: (errors: readonly EditorError[]) => void;
  /** El servidor ha aceptado el PUT: el borrador pasa a ser su respuesta. */
  markSaved: (doc: ItineraryDocument, version: string) => void;
  /** Guardar los datos del viaje sube la misma versión que usa el itinerario: sin esto, el siguiente PUT daría 412. */
  setVersion: (version: string) => void;
}

export type EditorStore = StoreApi<EditorState>;

/**
 * El estado del editor, aparte del del visor. Los formularios y la lista de
 * paradas leen de aquí y escriben con sus acciones, que envuelven las
 * funciones puras de `editor.ts`. Un store por viaje, creado en
 * `EditorStoreProvider`.
 */
export function createEditorStore(doc: ItineraryDocument, version: string, newId: IdGenerator = randomId): EditorStore {
  return createStore<EditorState>()((set, get) => {
    /**
     * Aplica una operación al borrador. Si no cambia nada no se notifica ni se
     * marca como sucio; `keep` decide qué errores del servidor siguen valiendo.
     */
    const edit = (next: Draft, keep: (error: ServerError) => boolean = () => true) => {
      const { draft, serverErrors } = get();
      if (next === draft) return;
      set({ draft: next, dirty: true, serverErrors: serverErrors.filter(keep) });
    };

    return {
      draft: fromDocument(doc),
      version,
      dirty: false,
      selectedStopId: null,
      serverErrors: [],

      addChapter: () => edit(addChapter(get().draft, newId), (e) => e.field !== 'chapters'),
      removeChapter: (chapterId) => {
        const { draft, selectedStopId } = get();
        const removed = draft.chapters.find((chapter) => chapter.id === chapterId);
        edit(removeChapter(draft, chapterId), (e) => e.chapterId !== chapterId);
        if (removed?.stops.some((stop) => stop.id === selectedStopId)) set({ selectedStopId: null });
      },
      moveChapter: (chapterId, direction) => edit(moveChapter(get().draft, chapterId, direction)),
      updateChapter: (chapterId, patch) =>
        edit(
          updateChapter(get().draft, chapterId, patch),
          (e) => !(e.chapterId === chapterId && e.stopId === null && e.field !== null && e.field in patch),
        ),

      addStop: (chapterId) => {
        const { draft } = get();
        const next = addStop(draft, chapterId, newId);
        edit(next, (e) => !(e.chapterId === chapterId && e.stopId === null && e.field === 'stops'));
        const added = next.chapters.find((chapter) => chapter.id === chapterId)?.stops.at(-1);
        if (next !== draft && added !== undefined) set({ selectedStopId: added.id });
      },
      removeStop: (stopId) => {
        edit(removeStop(get().draft, stopId), (e) => e.stopId !== stopId);
        if (get().selectedStopId === stopId) set({ selectedStopId: null });
      },
      moveStop: (stopId, direction) => edit(moveStop(get().draft, stopId, direction)),
      moveStopToChapter: (stopId, chapterId) => edit(moveStopToChapter(get().draft, stopId, chapterId)),
      updateStop: (stopId, patch) =>
        edit(
          updateStop(get().draft, stopId, patch),
          (e) => !(e.stopId === stopId && e.field !== null && e.field in patch),
        ),

      selectStop: (stopId) => set({ selectedStopId: stopId }),

      setServerErrors: (errors) => {
        const { draft } = get();
        set({ serverErrors: errors.map((error) => ({ ...error, ...locateError(draft, error.pointer) })) });
      },

      setVersion: (version) => set({ version }),

      markSaved: (saved, savedVersion) => {
        const draft = fromDocument(saved);
        const { selectedStopId } = get();
        const stillThere = draft.chapters.some((chapter) => chapter.stops.some((stop) => stop.id === selectedStopId));
        set({
          draft,
          version: savedVersion,
          dirty: false,
          serverErrors: [],
          selectedStopId: stillThere ? selectedStopId : null,
        });
      },
    };
  });
}
