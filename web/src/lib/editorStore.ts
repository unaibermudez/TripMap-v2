import { createStore, type StoreApi } from 'zustand/vanilla';
import { firstError, locatedErrors, touchedKey } from '@/lib/chapterErrors';
import {
  adoptSaved,
  fromDocument,
  joinChapter,
  locateError,
  markMissingChaptersNew,
  moveChapter,
  moveStop,
  moveStopToChapter,
  randomId,
  splitChapter,
  reorderStops,
  updateChapter,
  toInput,
  updateStop,
  validateDraft,
  withoutEmptyChapters,
  type ChapterPatch,
  type Direction,
  type Draft,
  type EditorError,
  type ErrorLocation,
  type IdGenerator,
  type ItineraryDocument,
  type StopPatch,
} from '@/lib/editor';
import { appendStop, backInPlace, lastDay, legKeys, lostChapter, restoreStop, setStopDay, takeStop, type NewStop, type RemovedStop } from '@/lib/editorDays';
import type { Leg } from '@/lib/distances';
import type { SuggestedOrder } from '@/lib/suggestedOrder';
import { NETWORK_ERROR, type ItineraryApi, type PutResult, type SaveStatus } from '@/lib/itinerarySave';
import { placementTarget } from '@/lib/editorMap';
import {
  proposalErrors,
  bulkNotice,
  pendingProposals,
  proposalNetworkError,
  withAcceptedStop,
  withStatus,
  type AcceptResult,
  type Correction,
  type ProposalErrors,
  type ProposalsApi,
  type StopProposalBatch,
} from '@/lib/stopProposals';
import { formValues, validateTripForm, type TripDetails, type TripFormValues, type TripPatch } from '@/lib/tripPatch';
import {
  isTripDirty,
  itineraryVersionAfterPatch,
  partialFailureMessage,
  planSave,
  tripFormPatch,
  TRIP_TOUCH_ID,
} from '@/lib/saveAll';
import type { TripApi, TripLoadResult, TripPatchResult, TripSaveOutcome, TripSaveStatus } from '@/lib/tripSave';

/**
 * Un error del servidor ya resuelto contra el borrador. Se guarda por ids, no
 * por índice, para que siga en su campo aunque se reordene el itinerario.
 */
export type ServerError = EditorError & ErrorLocation;

export interface EditorState {
  draft: Draft;
  /**
   * Distancia y duración por carretera del viaje leído, por id de la parada de
   * llegada, y de qué dependía cada una (`legKeys`): ver `currentLegs`.
   */
  legs: { byStop: Readonly<Record<string, Leg>>; keys: Readonly<Record<string, string>> };
  /** ETag de la versión de la que parte el borrador; va en `If-Match` al guardar. */
  version: string;
  /** Hay cambios sin guardar. */
  dirty: boolean;
  selectedStopId: string | null;
  serverErrors: ServerError[];
  saveStatus: SaveStatus;
  /** El mensaje del último guardado o recarga fallidos. */
  saveMessage: string | null;
  /** Guardado de los datos del viaje (PATCH), que comparte versión con el itinerario. */
  tripStatus: TripSaveStatus;
  tripFields: Record<string, string>;
  tripMessage: string | null;
  /** Versión leída tras un 412 del PATCH: solo vale para reintentarlo, el itinerario sigue con la suya. */
  tripRetryVersion: string | null;
  /** Los datos del viaje tal como están en el servidor; `null` si el editor se abre sin ellos (pruebas). */
  tripBase: TripDetails | null;
  /** Lo escrito en el formulario de datos del viaje; se guarda con el mismo «Guardar» que el itinerario. */
  tripValues: TripFormValues;
  /** Tras un intento de guardar fallido por validación se enseñan todos los errores del formulario. */
  tripRevealErrors: boolean;
  setTripValue: <K extends keyof TripFormValues>(key: K, value: TripFormValues[K]) => void;
  /**
   * Guarda lo que haya cambiado: los datos del viaje (PATCH) y el itinerario (PUT), en ese
   * orden y con la versión que devuelve el primero para el segundo. Si el primero falla no
   * se lanza el segundo; con errores de validación no se guarda nada.
   */
  saveAll: (api: ItineraryApi, trip: TripApi) => Promise<void>;
  /** El día elegido para las siguientes paradas con «Pasar al día N»; `null`, el último del viaje. */
  pendingDay: number | null;
  setPendingDay: (day: number | null) => void;
  /**
   * Lo último que se puede deshacer: una parada quitada o, si sigue en el viaje,
   * la que al cambiar de sitio dejó sin paradas su capítulo.
   */
  removed: RemovedStop | null;
  undoRemove: () => void;
  /** Deja de ofrecer «Deshacer». */
  forgetRemoved: () => void;
  proposals: ProposalsState;
  /** Abre el panel y lee el lote de propuestas. */
  openProposals: (api: ProposalsApi) => Promise<void>;
  closeProposals: () => void;
  /** Enfoca una propuesta (o ninguna): lo hacen el clic en su tarjeta y en su círculo del mapa. */
  focusProposal: (proposalId: string | null) => void;
  /** Mueve el punto de una propuesta: al aceptarla viaja como corrección de coordenadas. */
  moveProposal: (proposalId: string, coords: readonly [number, number]) => void;
  /** Lee el lote otra vez (el sondeo mientras se genera y tras una propuesta ya decidida). */
  refreshProposals: (api: ProposalsApi) => Promise<void>;
  /** Pide el análisis de las fotos del viaje. */
  requestProposals: (api: ProposalsApi) => Promise<void>;
  /**
   * Acepta una propuesta con el ETag del itinerario guardado. No corre con cambios
   * sin guardar: la respuesta sustituye al borrador y se perderían.
   */
  acceptProposal: (api: ProposalsApi, proposalId: string, correction?: Correction) => Promise<void>;
  discardProposal: (api: ProposalsApi, proposalId: string) => Promise<void>;
  /** Acepta en secuencia todas las pendientes, cada una con el ETag que devolvió la anterior; se para en la primera que no entra. */
  acceptAllProposals: (api: ProposalsApi) => Promise<void>;
  /** Descarta en secuencia todas las pendientes; se para en el primer fallo. */
  discardAllProposals: (api: ProposalsApi) => Promise<void>;
  /** Tras un 412 al aceptar: relee el itinerario guardado. */
  reloadAfterProposalConflict: (api: ItineraryApi) => Promise<void>;
  /** Modo «Mover en el mapa»: el siguiente clic recoloca la parada seleccionada. */
  placing: boolean;
  /** Campos de capítulos y paradas nuevos que ya se han tocado, por `touchedKey`: solo ellos enseñan sus errores. */
  touched: Readonly<Record<string, true>>;
  /** Tras un intento de guardar fallido se enseñan todos los errores, tocados o no. */
  revealErrors: boolean;
  /** Marca un campo como tocado (al salir de él). */
  touch: (id: string, field: string) => void;
  startPlacing: () => void;
  cancelPlacing: () => void;
  /** Coloca la parada que toque según `placementTarget` y sale del modo; sin objetivo no hace nada. */
  placeSelected: (coords: [number, number]) => void;
  /** Empieza un capítulo en esta parada. */
  splitChapter: (stopId: string) => void;
  /** Quita la división; sus paradas pasan al capítulo de al lado. */
  joinChapter: (chapterId: string) => void;
  moveChapter: (chapterId: string, direction: Direction) => void;
  updateChapter: (chapterId: string, patch: ChapterPatch) => void;
  /** Añade una parada en un lugar, al final del viaje, sin abrirla: se sigue buscando la siguiente. */
  addPlace: (place: NewStop) => void;
  /** Añade una parada sin lugar y la abre: el siguiente clic en el mapa la coloca. */
  addStopOnMap: (name: string) => void;
  /** Quita la parada y guarda en `removed` cómo devolverla. */
  removeStop: (stopId: string) => void;
  /** Cambia la parada de día; si hace falta, también de sitio (`setStopDay`). */
  setStopDay: (stopId: string, day: number) => void;
  moveStop: (stopId: string, direction: Direction) => void;
  moveStopToChapter: (stopId: string, chapterId: string) => void;
  /** Reordena las paradas de cada capítulo según el orden sugerido; los días se quedan en su posición. */
  applySuggestedOrder: (order: SuggestedOrder) => void;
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
  /**
   * Guarda los datos del viaje con `If-Match`. Comparte versión con el
   * itinerario, así que no corre a la vez que un guardado de este (daría un
   * 412 falso). Ante un 412 relee el viaje y devuelve su versión del servidor
   * para reintentar sin tocar el itinerario.
   */
  saveTripDetails: (api: TripApi, patch: TripPatch) => Promise<TripSaveOutcome | null>;
}

/** El panel de propuestas de parada: visible, qué se sabe del lote y qué está en curso. */
export interface ProposalsState {
  open: boolean;
  /** `none`: aún no se ha pedido el análisis; `error`: no se ha podido leer el lote. */
  status: 'loading' | 'none' | 'pending' | 'ready' | 'failed' | 'error';
  batch: StopProposalBatch | null;
  message: string | null;
  /** La propuesta que se está aceptando o descartando; solo hay una a la vez. */
  busyId: string | null;
  /** Una acción en bloque en curso: bloquea las demás. */
  bulk: 'accept' | 'discard' | null;
  /** Aviso corto sobre la lista (una propuesta ya decidida, por ejemplo). */
  notice: string | null;
  errors: Readonly<Record<string, ProposalErrors>>;
  /** 412 al aceptar: el itinerario guardado cambió. */
  conflict: boolean;
  /** La propuesta enfocada: la tarjeta resaltada en el panel y el círculo resaltado en el mapa. */
  focusedId: string | null;
  /** Los puntos que se han movido en el mapa; viajan como `lat`/`lng` al aceptar. */
  moved: Readonly<Record<string, readonly [number, number]>>;
}

const NO_PROPOSALS: ProposalsState = {
  open: false,
  status: 'loading',
  batch: null,
  message: null,
  busyId: null,
  bulk: null,
  notice: null,
  errors: {},
  conflict: false,
  focusedId: null,
  moved: {},
};

const EMPTY_TRIP = { title: '', description: null, idea: false, visibility: 'PRIVATE', startDate: null } as const;

export type EditorStore = StoreApi<EditorState>;

/** Hay cambios sin guardar, del itinerario o de los datos del viaje. */
export function hasUnsaved(state: Pick<EditorState, 'dirty' | 'tripBase' | 'tripValues'>): boolean {
  return state.dirty || isTripDirty(state.tripBase, state.tripValues);
}

/** Los tramos por carretera que siguen valiendo: los de las paradas cuya llegada no ha cambiado desde que se leyeron. */
export function currentLegs({ draft, legs }: Pick<EditorState, 'draft' | 'legs'>): Record<string, Leg> {
  const keys = legKeys(draft);
  return Object.fromEntries(Object.entries(legs.byStop).filter(([stopId]) => keys[stopId] !== undefined && keys[stopId] === legs.keys[stopId]));
}

/** El día en que caerá la siguiente parada. */
export function nextStopDay({ draft, pendingDay }: Pick<EditorState, 'draft' | 'pendingDay'>): number {
  return Math.max(pendingDay ?? 1, lastDay(draft));
}

/** El capítulo al que volver tras guardar: el del servidor si se ha enviado; si no, allí ya se ha borrado y vuelve como nuevo. */
function savedChapter(chapter: RemovedStop['chapter'], sent: Draft, saved: ItineraryDocument): RemovedStop['chapter'] {
  const kept = saved.chapters[sent.chapters.findIndex((other) => other.id === chapter.id)];
  return kept === undefined ? { ...chapter, isNew: true } : { ...chapter, id: kept.id, isNew: false };
}

/**
 * El estado del editor, aparte del del visor. Los formularios y la lista de
 * paradas leen de aquí y escriben con sus acciones, que envuelven las
 * funciones puras de `editor.ts`. Un store por viaje, creado en
 * `EditorStoreProvider`.
 */
export function createEditorStore(
  doc: ItineraryDocument,
  version: string,
  newId: IdGenerator = randomId,
  legs: Readonly<Record<string, Leg>> = {},
  trip: TripDetails | null = null,
): EditorStore {
  return createStore<EditorState>()((set, get) => {
    /** El viaje guardado no tiene paradas: volver a dejarlo vacío no es un cambio (y no se podría guardar). */
    let savedEmpty = doc.chapters.length === 0;

    /**
     * Aplica una operación al borrador. Si no cambia nada no se notifica ni se
     * marca como sucio; `keep` decide qué errores del servidor siguen valiendo.
     */
    const edit = (next: Draft, keep: (error: ServerError) => boolean = () => true) => {
      const { draft, serverErrors } = get();
      if (next === draft) return;
      set({ draft: next, dirty: next.chapters.length > 0 || !savedEmpty, serverErrors: serverErrors.filter(keep) });
    };

    /**
     * Cambia una parada de sitio. Si su capítulo desaparece, se puede deshacer; los
     * cambios siguientes de la misma parada (recorrer un selector con las flechas)
     * no pisan lo que había antes del primero, solo alargan el aviso.
     */
    const relocate = (stopId: string, next: Draft, keep?: (error: ServerError) => boolean) => {
      const { draft, removed } = get();
      edit(next, keep);
      if (next === draft) return;
      const lost = removed?.stop.id === stopId ? { ...removed } : lostChapter(draft, next, stopId);
      if (lost !== null) set({ removed: lost });
    };

    /** Editar un campo cuenta como tocarlo: desde ahí dice si es válido. */
    const markTouched = (id: string, fields: readonly string[]) => {
      const { touched } = get();
      const missing = fields.filter((field) => touched[touchedKey(id, field)] === undefined);
      if (missing.length === 0) return;
      set({ touched: { ...touched, ...Object.fromEntries(missing.map((field) => [touchedKey(id, field), true as const])) } });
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
            revealErrors: true,
            saveMessage: result.message,
            serverErrors: result.errors.map((error) => ({ ...error, ...locateError(sent, error.pointer) })),
          });
          get().selectFirstError();
          return;
        case 'failed':
          set({ saveStatus: 'failed', saveMessage: result.message });
      }
    };

    /** El PATCH de los datos del viaje, sin comprobar si hay otro guardado en curso (lo hace quien lo llama). */
    const patchTrip = async (api: TripApi, patch: TripPatch): Promise<TripSaveOutcome | null> => {
      const { version, tripRetryVersion } = get();
      const retry = tripRetryVersion !== null;
      set({ tripStatus: 'saving', tripFields: {}, tripMessage: null });
      let result: TripPatchResult;
      try {
        result = await api.patch(patch, tripRetryVersion ?? version);
      } catch {
        result = { kind: 'failed', message: NETWORK_ERROR };
      }
      switch (result.kind) {
        case 'saved':
          // Tras un 412 previo, la versión del itinerario no avanza (ver `itineraryVersionAfterPatch`); el PATCH sigue con la última conocida.
          set({
            version: itineraryVersionAfterPatch(version, result.version, retry),
            tripRetryVersion: retry ? result.version : null,
            tripBase: result.trip,
            tripStatus: 'saved',
            tripRevealErrors: false,
          });
          return { kind: 'saved', trip: result.trip };
        case 'conflict': {
          let loaded: TripLoadResult;
          try {
            loaded = await api.load();
          } catch {
            loaded = { kind: 'failed', message: NETWORK_ERROR };
          }
          if (loaded.kind === 'failed') {
            set({ tripStatus: 'failed', tripMessage: loaded.message });
            return null;
          }
          set({ tripStatus: 'conflict', tripRetryVersion: loaded.version, tripBase: loaded.trip });
          return { kind: 'conflict', trip: loaded.trip };
        }
        case 'invalid':
          set({ tripStatus: 'invalid', tripFields: result.fields, tripMessage: result.message });
          return null;
        case 'unverified':
          set({ tripStatus: 'unverified', tripMessage: 'Verifica tu correo para publicar.' });
          return null;
        case 'failed':
          set({ tripStatus: 'failed', tripMessage: result.message });
          return null;
      }
    };

    const setProposals = (patch: Partial<ProposalsState>) => set({ proposals: { ...get().proposals, ...patch } });

    const applyBatch = (batch: StopProposalBatch) =>
      setProposals({ batch, message: null, status: batch.status === 'PENDING' ? 'pending' : batch.status === 'FAILED' ? 'failed' : 'ready' });

    const failProposal = (proposalId: string, errors: ProposalErrors) =>
      setProposals({ busyId: null, errors: { ...get().proposals.errors, [proposalId]: errors } });

    /** Cada lectura o decisión del lote sube el contador: una respuesta de una petición anterior no pisa a la nueva. */
    let batchSeq = 0;

    const fetchBatch = async (api: ProposalsApi) => {
      const seq = ++batchSeq;
      try {
        const result = await api.load();
        if (seq !== batchSeq) return;
        if (result.kind === 'loaded') applyBatch(result.batch);
        else if (result.kind === 'none') setProposals({ status: 'none', batch: null });
        else setProposals({ status: 'error', message: result.message });
      } catch {
        if (seq === batchSeq) setProposals({ status: 'error', message: proposalNetworkError });
      }
    };

    type Outcome = AcceptResult['kind'] | 'skipped';

    /** Acepta una propuesta y deja el store con el resultado; devuelve cómo ha ido para que lo encadene la acción en bloque. */
    const acceptOne = async (api: ProposalsApi, proposalId: string, correction: Correction | undefined): Promise<Outcome> => {
      const { dirty, saveStatus, tripStatus, version, proposals } = get();
      if (proposals.busyId !== null || dirty || saveStatus === 'saving' || saveStatus === 'reloading' || tripStatus === 'saving') return 'skipped';
      // Lo que se envía; si se edita mientras tanto, la respuesta no puede pisarlo.
      const sent = get().draft;
      const { [proposalId]: _cleared, ...errors } = proposals.errors;
      setProposals({ busyId: proposalId, notice: null, errors });
      // El punto movido en el mapa es una corrección más, también en «Aceptar las N».
      const point = proposals.moved[proposalId];
      const sentCorrection: Correction | undefined = point === undefined ? correction : { ...correction, lng: point[0], lat: point[1] };
      let result: AcceptResult;
      try {
        result = await api.accept(proposalId, version, sentCorrection);
      } catch {
        result = { kind: 'failed', message: proposalNetworkError };
      }
      switch (result.kind) {
        case 'accepted': {
          // Misma vía que un guardado: el documento y el ETag nuevos, sin recargar.
          get().markSaved(result.document, result.version, sent);
          if (get().dirty) set({ draft: withAcceptedStop(get().draft, result.document, result.stopId) });
          get().selectStop(result.stopId);
          batchSeq += 1;
          const { batch } = get().proposals;
          setProposals({ busyId: null, ...(batch === null ? {} : { batch: withStatus(batch, proposalId, 'ACCEPTED') }) });
          return 'accepted';
        }
        case 'conflict':
          // Con cambios propios se usa el conflicto del guardado, que deja elegir; sin ellos, solo recargar.
          if (get().dirty) set({ saveStatus: 'conflict' });
          setProposals({ busyId: null, conflict: !get().dirty });
          return 'conflict';
        case 'stale':
          setProposals({ busyId: null, notice: result.message });
          await fetchBatch(api);
          return 'stale';
        case 'invalid':
          failProposal(proposalId, proposalErrors(result.errors, result.message));
          return 'invalid';
        case 'failed':
          failProposal(proposalId, { fields: {}, general: [result.message] });
          return 'failed';
      }
      return 'failed';
    };

    const discardOne = async (api: ProposalsApi, proposalId: string): Promise<'discarded' | 'stale' | 'failed'> => {
      setProposals({ busyId: proposalId, notice: null });
      let result;
      try {
        result = await api.discard(proposalId);
      } catch {
        result = { kind: 'failed', message: proposalNetworkError } as const;
      }
      if (result.kind === 'discarded') {
        batchSeq += 1;
        const { batch } = get().proposals;
        setProposals({ busyId: null, ...(batch === null ? {} : { batch: withStatus(batch, proposalId, 'DISCARDED') }) });
        return 'discarded';
      }
      if (result.kind === 'stale') {
        setProposals({ busyId: null, notice: result.message });
        await fetchBatch(api);
        return 'stale';
      }
      failProposal(proposalId, { fields: {}, general: [result.message] });
      return 'failed';
    };

    return {
      draft: fromDocument(doc),
      legs: { byStop: legs, keys: legKeys(fromDocument(doc)) },
      version,
      dirty: false,
      selectedStopId: null,
      serverErrors: [],
      saveStatus: 'idle',
      saveMessage: null,
      tripStatus: 'idle',
      tripFields: {},
      tripMessage: null,
      tripRetryVersion: null,
      tripBase: trip,
      tripValues: formValues(trip ?? EMPTY_TRIP),
      tripRevealErrors: false,
      pendingDay: null,
      removed: null,
      proposals: NO_PROPOSALS,
      placing: false,
      touched: {},
      revealErrors: false,

      touch: (id, field) => {
        const key = touchedKey(id, field);
        if (get().touched[key] === undefined) set({ touched: { ...get().touched, [key]: true } });
      },

      openProposals: async (api) => {
        setProposals({ open: true, notice: null });
        if (get().proposals.batch === null) {
          setProposals({ status: 'loading' });
          await fetchBatch(api);
        }
      },
      closeProposals: () => {
        setProposals({ open: false, focusedId: null, moved: {} });
      },
      focusProposal: (proposalId) => setProposals({ focusedId: proposalId }),
      moveProposal: (proposalId, coords) => {
        // Solo se mueven las pendientes; una decidida entre el arrastre y el soltar no se toca.
        if (!pendingProposals(get().proposals.batch).some((proposal) => proposal.id === proposalId)) return;
        setProposals({ focusedId: proposalId, moved: { ...get().proposals.moved, [proposalId]: coords } });
      },
      refreshProposals: (api) => fetchBatch(api),
      requestProposals: async (api) => {
        setProposals({ status: 'loading', message: null, notice: null });
        const seq = ++batchSeq;
        try {
          const result = await api.request();
          if (seq !== batchSeq) return;
          if (result.kind === 'requested') applyBatch(result.batch);
          else setProposals({ status: 'error', message: result.message });
        } catch {
          if (seq === batchSeq) setProposals({ status: 'error', message: proposalNetworkError });
        }
      },
      acceptProposal: async (api, proposalId, correction) => {
        if (get().proposals.bulk === null) await acceptOne(api, proposalId, correction);
      },
      acceptAllProposals: async (api) => {
        if (get().proposals.bulk !== null) return;
        const ids = pendingProposals(get().proposals.batch).map((proposal) => proposal.id);
        if (ids.length === 0) return;
        setProposals({ bulk: 'accept', notice: null });
        let done = 0;
        let last: Awaited<ReturnType<typeof acceptOne>> = 'accepted';
        for (const id of ids) {
          last = await acceptOne(api, id, undefined);
          if (last !== 'accepted') break;
          done += 1;
        }
        // Un 409 ya deja su aviso y relee la lista; el resto de paradas lo dice el resumen.
        const summary = last === 'stale' ? null : bulkNotice('accept', done, ids.length);
        setProposals({ bulk: null, ...(summary === null ? {} : { notice: summary }) });
      },
      discardAllProposals: async (api) => {
        if (get().proposals.bulk !== null) return;
        const ids = pendingProposals(get().proposals.batch).map((proposal) => proposal.id);
        if (ids.length === 0) return;
        setProposals({ bulk: 'discard', notice: null });
        let done = 0;
        let last: Awaited<ReturnType<typeof discardOne>> = 'discarded';
        for (const id of ids) {
          last = await discardOne(api, id);
          if (last !== 'discarded') break;
          done += 1;
        }
        const summary = last === 'stale' ? null : bulkNotice('discard', done, ids.length);
        setProposals({ bulk: null, ...(summary === null ? {} : { notice: summary }) });
      },
      discardProposal: async (api, proposalId) => {
        if (get().proposals.busyId === null && get().proposals.bulk === null) await discardOne(api, proposalId);
      },
      reloadAfterProposalConflict: async (api) => {
        setProposals({ conflict: false });
        // Si entretanto hay cambios propios, no se descartan sin avisar: conflicto del guardado, con sus dos salidas.
        if (get().dirty) {
          set({ saveStatus: 'conflict' });
          return;
        }
        await get().reloadSaved(api);
      },

      startPlacing: () => {
        if (get().selectedStopId !== null) set({ placing: true });
      },
      cancelPlacing: () => set({ placing: false }),
      placeSelected: (coords) => {
        const { draft, selectedStopId, placing } = get();
        const target = placementTarget(draft, selectedStopId, placing);
        if (target === null) return;
        get().updateStop(target, { coords });
        set({ placing: false });
      },

      splitChapter: (stopId) => edit(splitChapter(get().draft, stopId, newId)),
      joinChapter: (chapterId) => edit(joinChapter(get().draft, chapterId), (e) => e.chapterId !== chapterId || e.stopId !== null),
      moveChapter: (chapterId, direction) => edit(moveChapter(get().draft, chapterId, direction)),
      updateChapter: (chapterId, patch) => {
        edit(
          updateChapter(get().draft, chapterId, patch),
          (e) => !(e.chapterId === chapterId && e.stopId === null && e.field !== null && e.field in patch),
        );
        markTouched(chapterId, Object.keys(patch));
      },

      setPendingDay: (day) => set({ pendingDay: day }),
      addPlace: (place) => {
        const { draft } = appendStop(get().draft, place, nextStopDay(get()), newId);
        edit(draft, (e) => e.field !== 'chapters');
        set({ selectedStopId: null, placing: false, pendingDay: null });
      },
      addStopOnMap: (name) => {
        const { draft, stopId } = appendStop(get().draft, { name, country: null, coords: [] }, nextStopDay(get()), newId);
        edit(draft, (e) => e.field !== 'chapters');
        set({ selectedStopId: stopId, placing: false, pendingDay: null });
      },
      removeStop: (stopId) => {
        const taken = takeStop(get().draft, stopId);
        if (taken === null) return;
        edit(taken.draft, (e) => e.stopId !== stopId);
        const { removed } = get();
        // Si antes había hecho desaparecer su capítulo, deshacer vuelve a como estaba entonces.
        const pending = removed?.stop.id === stopId ? removed : null;
        set({ removed: pending === null ? taken.removed : { ...pending, stop: backInPlace(taken.removed.stop, pending.stop), next: pending.next ?? taken.removed.next } });
        if (get().selectedStopId === stopId) set({ selectedStopId: null, placing: false });
      },
      undoRemove: () => {
        const { draft, removed } = get();
        if (removed === null) return;
        edit(restoreStop(draft, removed));
        set({ removed: null });
      },
      forgetRemoved: () => set({ removed: null }),
      setStopDay: (stopId, day) => {
        relocate(stopId, setStopDay(get().draft, stopId, day), (e) => !(e.stopId === stopId && (e.field === 'dayStart' || e.field === 'dayEnd')));
        markTouched(stopId, ['dayStart']);
      },
      moveStop: (stopId, direction) => edit(moveStop(get().draft, stopId, direction)),
      moveStopToChapter: (stopId, chapterId) => relocate(stopId, withoutEmptyChapters(moveStopToChapter(get().draft, stopId, chapterId))),
      applySuggestedOrder: (order) => edit(reorderStops(get().draft, order.chapters)),
      updateStop: (stopId, patch) => {
        edit(
          updateStop(get().draft, stopId, patch),
          (e) => !(e.stopId === stopId && e.field !== null && e.field in patch),
        );
        markTouched(stopId, Object.keys(patch));
      },

      selectStop: (stopId) => set({ selectedStopId: stopId, placing: false }),

      setServerErrors: (errors) => {
        const { draft } = get();
        set({ serverErrors: errors.map((error) => ({ ...error, ...locateError(draft, error.pointer) })) });
      },

      saveTripDetails: async (api, patch) => {
        const { saveStatus, tripStatus, proposals } = get();
        if (tripStatus === 'saving' || saveStatus === 'saving' || saveStatus === 'reloading' || proposals.busyId !== null || proposals.bulk !== null) return null;
        return patchTrip(api, patch);
      },

      setTripValue: (key, value) => {
        const { tripValues, tripFields } = get();
        const { [key]: _cleared, ...fields } = tripFields;
        set({ tripValues: { ...tripValues, [key]: value }, tripFields: fields });
        get().touch(TRIP_TOUCH_ID, key);
      },

      saveAll: async (api, tripApi) => {
        const { saveStatus, tripStatus, proposals, tripBase, tripValues, dirty, draft } = get();
        if (tripStatus === 'saving' || saveStatus === 'saving' || saveStatus === 'reloading' || proposals.busyId !== null || proposals.bulk !== null) return;
        const tripPatch = tripBase === null ? {} : tripFormPatch(tripBase, tripValues);
        const plan = planSave({
          tripPatch,
          tripErrors: validateTripForm(tripValues),
          itineraryDirty: dirty,
          itineraryErrorCount: validateDraft(draft).length,
        });
        if (plan.kind === 'nothing') return;
        if (plan.kind === 'invalid') {
          set({ saveStatus: 'invalid', saveMessage: null, revealErrors: true, tripRevealErrors: true });
          return;
        }
        set({ saveStatus: 'saving', saveMessage: null });
        let tripSaved = false;
        for (const step of plan.steps) {
          if (step === 'trip') {
            const outcome = await patchTrip(tripApi, tripPatch);
            if (outcome?.kind !== 'saved') {
              // Lo que falló: el mensaje del PATCH; el itinerario ni se intenta.
              const { tripStatus: failed, tripMessage } = get();
              const message =
                failed === 'conflict'
                  ? 'Alguien ha cambiado el viaje. Se ha leído su versión actual; revisa los datos y vuelve a guardar. La ruta no se ha guardado.'
                  : `No se han guardado los datos del viaje. ${tripMessage ?? 'Revisa los campos marcados.'} La ruta no se ha guardado.`;
              set({ saveStatus: 'failed', saveMessage: message });
              return;
            }
            tripSaved = true;
            // Si no se ha seguido escribiendo, el formulario pasa a lo guardado (sin espacios sobrantes).
            const { tripBase: saved, tripValues: written } = get();
            if (saved !== null && Object.keys(tripFormPatch(saved, written)).length === 0) set({ tripValues: formValues(saved) });
          } else {
            await put(api, get().version);
            const { saveStatus: after, saveMessage } = get();
            if (tripSaved && after === 'failed') set({ saveMessage: partialFailureMessage(saveMessage) });
            return;
          }
        }
        set({ saveStatus: 'saved', tripRevealErrors: false });
      },

      markSaved: (saved, savedVersion, sent) => {
        const { draft: current, selectedStopId, removed } = get();
        savedEmpty = saved.chapters.length === 0;
        const unchanged = sent === undefined || current === sent;
        const draft = unchanged ? fromDocument(saved) : adoptSaved(current, sent, saved);
        const stillThere = draft.chapters.some((chapter) => chapter.stops.some((stop) => stop.id === selectedStopId));
        set({
          draft,
          version: savedVersion,
          dirty: !unchanged,
          // La versión del itinerario es ya la más reciente: el PATCH parte de ella.
          tripRetryVersion: null,
          // Al recargar se parte de otro borrador.
          removed: removed === null || sent === undefined ? null : { ...removed, chapter: savedChapter(removed.chapter, sent, saved) },
          serverErrors: [],
          selectedStopId: stillThere ? selectedStopId : null,
          revealErrors: false,
        });
      },

      save: async (api) => {
        const { dirty, saveStatus, draft, version } = get();
        // Aceptar una propuesta cambia la versión: no corren a la vez.
        if (!dirty || saveStatus === 'saving' || saveStatus === 'reloading' || get().tripStatus === 'saving' || get().proposals.busyId !== null || get().proposals.bulk !== null) return;
        if (validateDraft(draft).length > 0) {
          set({ saveStatus: 'invalid', saveMessage: null, revealErrors: true });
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
        if (get().proposals.busyId !== null || get().proposals.bulk !== null) return;
        set({ saveStatus: 'saving', saveMessage: null });
        const loaded = await load(api);
        if (loaded.kind === 'failed') {
          set({ saveStatus: 'conflict', saveMessage: loaded.message });
          return;
        }
        // Un capítulo borrado en el servidor ya no se puede enviar con su id: se crea de nuevo.
        const draft = markMissingChaptersNew(get().draft, loaded.document);
        if (draft !== get().draft) set({ draft });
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
