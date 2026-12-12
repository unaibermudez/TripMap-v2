import { createStore, type StoreApi } from 'zustand/vanilla';
import { firstError, locatedErrors } from '@/lib/chapterErrors';
import {
  addChapter,
  adoptSaved,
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
  toInput,
  updateStop,
  validateDraft,
  type ChapterPatch,
  type Direction,
  type Draft,
  type EditorError,
  type ErrorLocation,
  type IdGenerator,
  type ItineraryDocument,
  type StopPatch,
} from '@/lib/editor';
import { NETWORK_ERROR, type ItineraryApi, type PutResult, type SaveStatus } from '@/lib/itinerarySave';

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
  saveStatus: SaveStatus;
  /** El mensaje del último guardado o recarga fallidos. */
  saveMessage: string | null;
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
  /**
   * El servidor ha aceptado el PUT de `sent`. Si el borrador no ha cambiado
   * desde el envío, pasa a ser la respuesta; si se ha seguido editando, se
   * conserva lo editado (sigue sucio) con lo que asignó el servidor.
   */
  markSaved: (doc: ItineraryDocument, version: string, sent?: Draft) => void;
  /**
   * Guarda el borrador con `If-Match`. No hace nada sin cambios o con otro
   * guardado en curso; con errores del cliente no envía y pasa a `invalid`.
   */
  save: (api: ItineraryApi) => Promise<void>;
  /** Tras un 412: descarta el borrador y parte de la versión guardada. */
  reloadSaved: (api: ItineraryApi) => Promise<void>;
  /** Tras un 412: lee la versión actual solo por su ETag y guarda encima el borrador. */
  overwrite: (api: ItineraryApi) => Promise<void>;
  /** Selecciona la parada del primer error y dice dónde está, para llevar allí la vista. */
  selectFirstError: () => ErrorLocation | null;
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

    const load = async (api: ItineraryApi) => {
      try {
        return await api.load();
      } catch {
        return { kind: 'failed', message: NETWORK_ERROR } as const;
      }
    };

    /** Envía el borrador actual con `version`; lo que se edite mientras tanto se conserva (`markSaved`). */
    const put = async (api: ItineraryApi, ifMatch: string) => {
      const sent = get().draft;
      set({ saveStatus: 'saving', saveMessage: null });
      let result: PutResult;
      try {
        result = await api.put(toInput(sent), ifMatch);
      } catch {
        result = { kind: 'failed', message: NETWORK_ERROR };
      }
      switch (result.kind) {
        case 'saved':
          get().markSaved(result.document, result.version, sent);
          set({ saveStatus: 'saved' });
          return;
        case 'conflict':
          set({ saveStatus: 'conflict' });
          return;
        case 'invalid':
          // Los punteros son sobre lo enviado; resueltos contra `sent` dan los ids, que siguen valiendo.
          set({
            saveStatus: 'invalid',
            saveMessage: result.message,
            serverErrors: result.errors.map((error) => ({ ...error, ...locateError(sent, error.pointer) })),
          });
          get().selectFirstError();
          return;
        case 'failed':
          set({ saveStatus: 'failed', saveMessage: result.message });
      }
    };

    return {
      draft: fromDocument(doc),
      version,
      dirty: false,
      selectedStopId: null,
      serverErrors: [],
      saveStatus: 'idle',
      saveMessage: null,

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

      markSaved: (saved, savedVersion, sent) => {
        const { draft: current, selectedStopId } = get();
        const unchanged = sent === undefined || current === sent;
        const draft = unchanged ? fromDocument(saved) : adoptSaved(current, sent, saved);
        const stillThere = draft.chapters.some((chapter) => chapter.stops.some((stop) => stop.id === selectedStopId));
        set({
          draft,
          version: savedVersion,
          dirty: !unchanged,
          serverErrors: [],
          selectedStopId: stillThere ? selectedStopId : null,
        });
      },

      save: async (api) => {
        const { dirty, saveStatus, draft, version } = get();
        if (!dirty || saveStatus === 'saving' || saveStatus === 'reloading') return;
        if (validateDraft(draft).length > 0) {
          set({ saveStatus: 'invalid', saveMessage: null });
          return;
        }
        await put(api, version);
      },

      reloadSaved: async (api) => {
        set({ saveStatus: 'reloading', saveMessage: null });
        const loaded = await load(api);
        if (loaded.kind === 'failed') {
          set({ saveStatus: 'conflict', saveMessage: loaded.message });
          return;
        }
        get().markSaved(loaded.document, loaded.version);
        set({ saveStatus: 'idle' });
      },

      overwrite: async (api) => {
        set({ saveStatus: 'saving', saveMessage: null });
        const loaded = await load(api);
        if (loaded.kind === 'failed') {
          set({ saveStatus: 'conflict', saveMessage: loaded.message });
          return;
        }
        await put(api, loaded.version);
      },

      selectFirstError: () => {
        const { draft, serverErrors } = get();
        const first = firstError(draft, locatedErrors(draft, serverErrors));
        if (first !== null && first.stopId !== null) set({ selectedStopId: first.stopId });
        return first;
      },
    };
  });
}
