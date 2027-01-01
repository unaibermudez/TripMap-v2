import { confirmedBy, unconfirmedFields, type Candidate } from '@/lib/confirm';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { createAutosave, systemClock, type Attempt, type Clock } from '@/lib/autosave';
import { firstError, isEditable, locatedErrors, touchedKey } from '@/lib/chapterErrors';
import {
  adoptSaved,
  allStops,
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
import { NETWORK_ERROR, type ItineraryApi, type PutResult, type SaveState, type SaveStatus } from '@/lib/itinerarySave';
import { createLegsPoll } from '@/lib/legsPoll';
import { sameContent, sendable } from '@/lib/sendable';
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
import { isTripDirty, rebaseTripValues, sendableTripPatch, TRIP_TOUCH_ID } from '@/lib/tripForm';
import type { TripApi, TripPatchResult, TripSaveStatus } from '@/lib/tripSave';
import { omittedPhotosText, RESTORE_CHANGED, RESTORE_GONE, RESTORE_UNKNOWN, RESTORE_UNLOADED, RESTORE_UNSAVED, type RestoreResult, type TripBackupApi } from '@/lib/tripBackup';

/**
 * Un error del servidor ya resuelto contra el borrador. Se guarda por ids, no
 * por índice, para que siga en su campo aunque se reordene el itinerario.
 */
export type ServerError = EditorError & ErrorLocation;

/** El acceso al servidor de un viaje, y el reloj con el que se espera. */
export interface EditorServices {
  itinerary: ItineraryApi;
  trip: TripApi;
  backup: TripBackupApi;
  /** Las distancias por carretera de lo guardado; `null` si no se han podido leer. */
  legs: () => Promise<Record<string, Leg> | null>;
  clock?: Clock;
}

export interface EditorState {
  draft: Draft;
  /** La ruta tal como está en el servidor. */
  saved: Draft;
  /**
   * Distancia y duración por carretera del viaje leído, por id de la parada de
   * llegada, y de qué dependía cada una (`legKeys`): ver `currentLegs`.
   */
  legs: { byStop: Readonly<Record<string, Leg>>; keys: Readonly<Record<string, string>> };
  /** ETag de la versión de la que parte el borrador; va en `If-Match` al guardar. */
  version: string;
  /** La ruta escrita no es la guardada, aunque lo que falte esté a medias y no se pueda enviar. */
  dirty: boolean;
  /** Hay algo que se puede enviar y todavía no está en el servidor. */
  pending: boolean;
  /** Hay un guardado en vuelo: hasta que se responde no se sabe qué tiene el servidor. */
  sending: boolean;
  /** Algo enviado sin saber si el servidor lo ha guardado: hasta confirmarlo, nada se da por guardado. */
  unconfirmed: boolean;
  /** Algo de lo escrito no es válido: lo demás se guarda igual. */
  incomplete: boolean;
  selectedStopId: string | null;
  serverErrors: ServerError[];
  saveStatus: SaveStatus;
  /** Por qué no ha entrado el último guardado o recarga; sigue a la vista mientras se reintenta. */
  saveMessage: string | null;
  /** El cambio de visibilidad, que se hace al compartir y no con el guardado automático. */
  tripStatus: TripSaveStatus;
  tripFields: Record<string, string>;
  tripMessage: string | null;
  /** Se pidió cambiar la visibilidad, no hubo respuesta y no se ha podido releer: la de `tripBase` puede no ser la real. */
  visibilityUnknown: boolean;
  /** Los datos del viaje tal como están en el servidor; `null` si el editor se abre sin ellos (pruebas). */
  tripBase: TripDetails | null;
  /** Lo escrito en el formulario de datos del viaje; se guarda solo, como la ruta. */
  tripValues: TripFormValues;
  /** Se ha pedido ver lo que falta: se enseñan todos los errores del formulario. */
  tripRevealErrors: boolean;
  setTripValue: <K extends keyof TripFormValues>(key: K, value: TripFormValues[K]) => void;
  /** Empieza el guardado automático; devuelve cómo pararlo, sin temporizadores vivos. */
  connect: () => () => void;
  /** Guarda ya lo pendiente. Termina cuando no queda nada que enviar o no se ha podido. */
  flush: () => Promise<void>;
  /** «Reintentar»: no espera al siguiente intento y repite también lo que el servidor rechazó. */
  retrySave: () => void;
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
  /** Acepta una propuesta. Antes se guarda lo pendiente; lo que siga a medias se conserva. */
  acceptProposal: (api: ProposalsApi, proposalId: string, correction?: Correction) => Promise<void>;
  discardProposal: (api: ProposalsApi, proposalId: string) => Promise<void>;
  /** Acepta en secuencia todas las pendientes, cada una con el ETag que devolvió la anterior; se para en la primera que no entra. */
  acceptAllProposals: (api: ProposalsApi) => Promise<void>;
  /** Descarta en secuencia todas las pendientes; se para en el primer fallo. */
  discardAllProposals: (api: ProposalsApi) => Promise<void>;
  /** Tras un 412 al aceptar: relee el itinerario guardado. */
  reloadAfterProposalConflict: () => Promise<void>;
  /** Modo «Mover en el mapa»: el siguiente clic recoloca la parada seleccionada. */
  placing: boolean;
  /** Campos de capítulos y paradas nuevos que ya se han tocado, por `touchedKey`: solo ellos enseñan sus errores. */
  touched: Readonly<Record<string, true>>;
  /** Se ha pedido ver lo que falta: se enseñan todos los errores, tocados o no. */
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
  /** Tras un 412: descarta lo escrito y parte de lo guardado. */
  reloadSaved: () => Promise<void>;
  /** Tras un 412: guarda lo que se ha cambiado aquí encima de la versión actual. */
  overwrite: () => Promise<void>;
  /** Cuándo se guardó la copia previa que se puede restaurar; `null` si no hay o no se sabe. */
  backupSavedAt: string | null;
  /** La restauración que se está confirmando o haciendo. */
  restore: RestoreState | null;
  openRestore: () => void;
  /** Subidas de fotos en curso: al acabar entran en el borrador, así que mientras tanto no se restaura. */
  uploads: number;
  /** Apunta una subida; devuelve cómo darla por terminada. */
  startUpload: () => () => void;
  /** La versión sobre la que se intentó restaurar sin saber el resultado: un conflicto en ella puede venir de ahí. */
  unsureRestoreVersion: string | null;
  /** Restaura, o repite lo que haya fallado. Con una petición en curso no hace nada. */
  confirmRestore: () => Promise<void>;
  closeRestore: () => Promise<void>;
  /** Enseña todos los errores, selecciona la parada del primero y dice dónde está, para llevar allí la vista. */
  revealFirstError: () => ErrorLocation | null;
  /**
   * Cambia los datos del viaje fuera del formulario (la visibilidad), con lo
   * pendiente ya guardado. Devuelve el viaje, o `null` si no ha podido ser.
   */
  saveTripDetails: (patch: TripPatch) => Promise<TripDetails | null>;
  /** Con la visibilidad sin saber, lo intenta otra vez. */
  checkVisibility: () => Promise<void>;
  /** Relee si un administrador ha retirado el viaje. Si no se puede leer, todo sigue igual. */
  checkWithdrawal: () => Promise<void>;
}

export interface RestoreState {
  /**
   * `failed` se puede reintentar y `stopped` no; `unloaded`: restaurado, pero sin leer todavía el resultado;
   * `done`: restaurado y a la vista.
   */
  phase: 'confirm' | 'busy' | 'failed' | 'stopped' | 'unloaded' | 'done';
  savedAt: string;
  message: string | null;
  omittedPhotos: number;
  /** Un intento sin respuesta puede haber restaurado ya. */
  maybeRestored: boolean;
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

/**
 * Al salir se perdería algo, de la ruta o de los datos del viaje. Con un
 * guardado en vuelo, también: puede llevar algo que se acaba de deshacer.
 */
export function hasUnsaved(state: Pick<EditorState, 'dirty' | 'sending' | 'unconfirmed' | 'tripBase' | 'tripValues'>): boolean {
  return state.sending || state.unconfirmed || state.dirty || isTripDirty(state.tripBase, state.tripValues);
}

/** Lo que dice la cabecera. Lo pendiente ya cuenta como «Guardando»: así no cambia con cada tecla. */
export function saveState(state: EditorState): SaveState {
  const { saveStatus } = state;
  if (saveStatus === 'conflict' || saveStatus === 'reloading') return saveStatus;
  if (saveStatus === 'failed' && hasUnsaved(state)) return 'failed';
  if (state.sending || state.pending) return 'saving';
  if (state.incomplete) return 'incomplete';
  // Nunca se da por guardado lo que no lo está.
  return hasUnsaved(state) ? 'failed' : 'saved';
}

const NOT_SAVED = 'No se han podido guardar los últimos cambios. Siguen aquí. Se volverá a intentar solo.';
const WRITTEN_MEANWHILE = 'Has seguido escribiendo durante la recarga, así que no se ha descartado nada. Vuelve a elegir.';
const RESTORED_MEANWHILE = 'Se ha restaurado, pero mientras tanto ha cambiado algo aquí, así que no se ha descartado nada. Elige con qué te quedas.';
const UNVERIFIED = 'Verifica tu correo para publicar.';
const SAVE_FIRST = 'Antes hay que guardar tus cambios y no se ha podido. Inténtalo de nuevo.';

/** Los tramos por carretera que siguen valiendo: los de las paradas cuya llegada no ha cambiado desde que se leyeron. */
export function currentLegs({ draft, legs }: Pick<EditorState, 'draft' | 'legs'>): Record<string, Leg> {
  const keys = legKeys(draft);
  return Object.fromEntries(Object.entries(legs.byStop).filter(([stopId]) => keys[stopId] !== undefined && keys[stopId] === legs.keys[stopId]));
}

/** El día en que caerá la siguiente parada. */
export function nextStopDay({ draft, pendingDay }: Pick<EditorState, 'draft' | 'pendingDay'>): number {
  return Math.max(pendingDay ?? 1, lastDay(draft));
}

/** El capítulo al que volver tras guardar: el del servidor si se ha enviado; si no, allí ya no existe y vuelve como nuevo. */
function savedChapter(chapter: RemovedStop['chapter'], sent: Draft, saved: ItineraryDocument): RemovedStop['chapter'] {
  const kept = saved.chapters[sent.chapters.findIndex((other) => other.id === chapter.id)];
  return kept === undefined ? { ...chapter, isNew: true } : { ...chapter, id: kept.id, isNew: false };
}

/** El capítulo de «Deshacer», si ya no está en el servidor, vuelve como nuevo. */
function removedFrom(removed: RemovedStop | null, saved: ItineraryDocument): RemovedStop | null {
  if (removed === null || saved.chapters.some(({ id }) => id === removed.chapter.id)) return removed;
  return { ...removed, chapter: { ...removed.chapter, isNew: true } };
}

/** Las paradas a las que se llega por carretera y aún no tienen distancia. Sin modo cuenta como coche, igual que en el servidor. */
function missingLegs(saved: Draft, legs: EditorState['legs']): boolean {
  const known = currentLegs({ draft: saved, legs });
  return allStops(saved)
    .slice(1)
    .some(({ id, arrivalMode }) => (arrivalMode === null || arrivalMode === 'car' || arrivalMode === 'bus') && known[id] === undefined);
}

/** Tras guardar, un error puede seguir en una parada que ha cambiado de capítulo o ya no está. */
function stillLocated(draft: Draft, errors: readonly ServerError[]): ServerError[] {
  return errors.flatMap((error) => {
    const chapter = draft.chapters.find(({ id, stops }) => (error.stopId === null ? id === error.chapterId : stops.some((stop) => stop.id === error.stopId)));
    return chapter === undefined ? [] : [{ ...error, chapterId: chapter.id }];
  });
}

/**
 * El estado del editor, aparte del del visor. Los formularios y la lista de
 * paradas leen de aquí y escriben con sus acciones, que envuelven las
 * funciones puras de `editor.ts`. Un store por viaje, creado en
 * `EditorStoreProvider`. Sin `services` no guarda (pruebas de las operaciones).
 */
export function createEditorStore(
  doc: ItineraryDocument,
  version: string,
  newId: IdGenerator = randomId,
  legs: Readonly<Record<string, Leg>> = {},
  trip: TripDetails | null = null,
  services: EditorServices | null = null,
): EditorStore {
  return createStore<EditorState>()((set, get) => {
    const clock = services?.clock ?? systemClock;
    /**
     * Lo último que el servidor ha rechazado de cada parte. Enviarlo otra vez
     * daría lo mismo: hasta que cambie algo no cuenta como pendiente.
     */
    let rejectedRoute: string | null = null;
    let rejectedTrip: string | null = null;
    /** El rechazo de la ruta está entero en campos que se pueden corregir: basta con señalarlos. */
    let routeExplained = false;
    /** Por qué no ha entrado algo en el guardado en curso. */
    let problem: string | null = null;
    /** Lo enviado, todo sobre la misma versión, sin saber si ha entrado. */
    let candidates: Candidate[] = [];
    /**
     * Cambios de visibilidad sin respuesta. No se reenvían, pero un 412 puede ser suyo.
     * Dejan de poder entrar en cuanto cambia la versión.
     */
    let lost: Candidate[] = [];
    /** Con un fallo sin respuesta el envío se apunta; con una respuesta que aclara qué hay guardado, se olvidan todos. */
    const track = (result: PutResult | TripPatchResult, sent: Candidate) => {
      if (result.kind === 'conflict') return;
      if (result.kind === 'failed' && result.unknown === true) {
        candidates.push(sent);
        // Sin `commit`: avisaría a la cola a mitad del envío y programaría otro antes que el reintento.
        set({ unconfirmed: true, pending: true });
      }
      // Un 409 o un 429 no dicen nada de lo anterior.
      else if (result.kind === 'failed' && result.retry !== undefined) return;
      else if (candidates.length === 0) return;
      else {
        candidates = [];
        commit({ unconfirmed: false });
      }
    };

    /** Lo que falta por enviar de cada parte; con `rejected`, el servidor ya lo ha rechazado tal cual. */
    const outgoing = ({ draft, saved, serverErrors, tripBase, tripValues, tripFields }: EditorState) => {
      // Sin confirmar lo último, se reenvía aunque aquí se haya deshecho: el servidor puede tener otra cosa.
      const resend = candidates.some(({ kind }) => kind === 'route');
      const next = draft === saved && !resend ? null : sendable(draft, saved, serverErrors);
      const route = next === null || (!resend && sameContent(next, saved)) ? null : next;
      const patch = tripBase === null ? {} : { ...unconfirmedFields(candidates, tripBase), ...sendableTripPatch(tripBase, tripValues, tripFields) };
      const trip = Object.keys(patch).length === 0 ? null : patch;
      const routeRejected = route !== null && JSON.stringify(toInput(route)) === rejectedRoute;
      const tripRejected = trip !== null && JSON.stringify(trip) === rejectedTrip;
      return { route: routeRejected ? null : route, trip: tripRejected ? null : trip, rejected: (routeRejected && !routeExplained) || tripRejected };
    };

    /** Aplica un cambio y recalcula lo que depende de él: si queda algo sin guardar, por enviar o a medias. */
    const commit = (changes: Partial<EditorState>) => {
      // Con una versión nueva ya se sabe qué hay en el servidor.
      if (changes.version !== undefined) lost = [];
      const patch = changes.version === undefined ? changes : { ...changes, visibilityUnknown: false };
      const next = { ...get(), ...patch };
      // Un viaje que nunca ha tenido paradas no está a medias: está vacío.
      const empty = next.draft.chapters.length === 0 && next.saved.chapters.length === 0;
      const tripInvalid = Object.keys({ ...validateTripForm(next.tripValues, next.tripBase), ...next.tripFields }).length > 0;
      const routeInvalid = next.serverErrors.length > 0 || (!empty && validateDraft(next.draft).length > 0);
      const { route, trip: tripPatch } = outgoing(next);
      const pending = route !== null || tripPatch !== null || next.unconfirmed;
      // Lo que no había llegado al servidor se ha deshecho o está ahora a medias: ya no hay nada que reintentar.
      const settled = next.saveStatus === 'failed' && next.saveMessage === NOT_SAVED && !pending;
      set({
        ...patch,
        ...(settled ? { saveStatus: 'idle' as const, saveMessage: null } : {}),
        dirty: !sameContent(next.draft, next.saved),
        pending,
        incomplete: routeInvalid || (next.tripBase !== null && tripInvalid),
        revealErrors: next.revealErrors && routeInvalid,
        tripRevealErrors: next.tripRevealErrors && tripInvalid,
      });
      autosave.touch();
    };

    /**
     * Aplica una operación al borrador. Si no cambia nada no se notifica ni se
     * marca como sucio; `keep` decide qué errores del servidor siguen valiendo.
     */
    const edit = (next: Draft, keep: (error: ServerError) => boolean = () => true) => {
      const { draft, serverErrors } = get();
      if (next === draft) return;
      commit({ draft: next, serverErrors: serverErrors.filter(keep) });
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

    /** El editor sigue abierto. */
    let live = true;
    const legsPoll = createLegsPoll({
      clock,
      read: async (isCurrent) => {
        const keys = legKeys(get().saved);
        const byStop = (await services?.legs()) ?? null;
        if (byStop === null || !isCurrent()) return false;
        set({ legs: { byStop, keys } });
        return !missingLegs(get().saved, get().legs);
      },
    });

    /** Lo que hay ahora en el servidor. Si la ruta cambia, sus distancias se vuelven a pedir. */
    const adopt = (patch: Pick<EditorState, 'saved' | 'version'> & Partial<EditorState>) => {
      const before = JSON.stringify(legKeys(get().saved));
      commit(patch);
      if (JSON.stringify(legKeys(patch.saved)) !== before && live && missingLegs(patch.saved, get().legs)) legsPoll.start();
    };

    /** `sent` está guardado en `document`, con esa versión. */
    const acceptRoute = (sent: Draft, document: ItineraryDocument, version: string, trip: Partial<EditorState> = {}) => {
      const { draft: current, removed, serverErrors } = get();
      // Lo que se ha deshecho o completado entretanto puede estar en un capítulo que este guardado ha borrado.
      const draft = markMissingChaptersNew(adoptSaved(current, sent, document), document);
      rejectedRoute = null;
      adopt({
        ...trip,
        draft,
        // Lo enviado y no la respuesta: si el servidor lo normaliza, no parecerá que falta por guardar.
        saved: adoptSaved(sent, sent, document),
        version,
        removed: removed === null ? null : { ...removed, chapter: savedChapter(removed.chapter, sent, document) },
        serverErrors: stillLocated(draft, serverErrors),
      });
    };

    /**
     * La versión del servidor ya no es la nuestra. Si hay envíos sin confirmar,
     * puede ser uno de ellos: entonces se adopta y devuelve `null`. Si no, o si
     * ha guardado otro, devuelve cómo acaba el guardado.
     */
    const onConflict = async (): Promise<Attempt | null> => {
      const sent = [...candidates, ...lost];
      if (sent.length === 0 || services === null) {
        commit({ saveStatus: 'conflict', saveMessage: null });
        return { kind: 'done' };
      }
      const failed = () => ({ kind: 'failed', message: NETWORK_ERROR }) as const;
      const trip = await services.trip.load().catch(failed);
      const route = trip.kind === 'failed' ? trip : await services.itinerary.load().catch(failed);
      if (trip.kind === 'failed' || route.kind === 'failed') {
        problem = NOT_SAVED;
        return { kind: 'retry', afterMs: null };
      }
      const { tripBase, saved, version } = get();
      // La misma versión: no ha entrado nada.
      const unchanged = trip.version === version;
      const match = unchanged ? undefined : confirmedBy(sent, { trip: trip.trip, document: route.document }, tripBase, saved);
      if (!unchanged && match === undefined) {
        commit({ saveStatus: 'conflict', saveMessage: null });
        return { kind: 'done' };
      }
      candidates = [];
      if (match === undefined) commit({ unconfirmed: false });
      else if (match.kind === 'route') acceptRoute(match.sent, route.document, trip.version, { unconfirmed: false, tripBase: trip.trip });
      else {
        rejectedTrip = null;
        commit({ unconfirmed: false, version: trip.version, tripBase: trip.trip });
      }
      return null;
    };

    /** Relee el viaje tras un cambio de visibilidad sin respuesta; si no se puede, sigue sin saberse. */
    const verifyVisibility = async () => {
      const outcome = await onConflict();
      // Se cuenta al compartir, no como un guardado que reintentar.
      problem = null;
      set({ visibilityUnknown: outcome !== null });
    };

    /** Si el viaje está retirado, según el servidor; lo deja anotado sin tocar el borrador. */
    const learnWithdrawal = async (): Promise<boolean> => {
      const { tripBase, version, saveStatus } = get();
      if (services === null || tripBase === null) return false;
      const loaded = await services.trip.load().catch(() => null);
      if (loaded?.kind !== 'loaded') return false;
      const { trip } = loaded;
      const withdrawn = trip.withdrawnAt != null;
      if (trip.withdrawnAt === tripBase.withdrawnAt) return withdrawn;
      // Retirar sube la versión en uno: si no hay más diferencia, nadie ha tocado el contenido y se sigue desde ahí.
      if (withdrawn && saveStatus !== 'conflict' && version === `"${trip.version - 1}"`) commit({ version: loaded.version, tripBase: trip });
      // Si hay algo más, la versión se queda como estaba y el siguiente guardado avisa del conflicto.
      else if (withdrawn) commit({ tripBase: { ...tripBase, withdrawnAt: trip.withdrawnAt, visibility: 'PRIVATE' }, visibilityUnknown: false });
      else commit({ tripBase: { ...tripBase, withdrawnAt: null } });
      return withdrawn;
    };

    /** El PUT de lo que se puede enviar. La respuesta solo aporta la versión, los slugs y los ids de capítulo. */
    const putRoute = async (api: ItineraryApi, sent: Draft): Promise<Attempt> => {
      const input = toInput(sent);
      let result: PutResult;
      try {
        result = await api.put(input, get().version);
      } catch {
        result = { kind: 'failed', message: NETWORK_ERROR, retry: { afterMs: null }, unknown: true };
      }
      track(result, { kind: 'route', input, sent });
      switch (result.kind) {
        case 'saved':
          acceptRoute(sent, result.document, result.version);
          return { kind: 'done' };
        case 'conflict':
          return (await onConflict()) ?? { kind: 'done' };
        case 'invalid': {
          rejectedRoute = JSON.stringify(input);
          // Los punteros son sobre lo enviado; resueltos contra `sent` dan los ids, que siguen valiendo.
          const found = result.errors.map((error) => ({ ...error, ...locateError(sent, error.pointer) }));
          const editable = found.filter(isEditable);
          commit({ serverErrors: [...get().serverErrors, ...editable] });
          // Lo que no se puede corregir en ningún campo se dice aparte: no ha entrado.
          routeExplained = found.length > 0 && editable.length === found.length;
          if (!routeExplained) problem = result.message;
          return { kind: 'done' };
        }
        case 'failed':
          if (result.retry !== undefined) {
            problem = NOT_SAVED;
            return { kind: 'retry', ...result.retry };
          }
          rejectedRoute = JSON.stringify(input);
          routeExplained = false;
          problem = result.message;
          commit({});
          return { kind: 'done' };
      }
    };

    const patchTrip = async (api: TripApi, patch: TripPatch): Promise<TripPatchResult> => {
      try {
        return await api.patch(patch, get().version);
      } catch {
        return { kind: 'failed', message: NETWORK_ERROR, retry: { afterMs: null }, unknown: true };
      }
    };

    /** El PATCH del formulario; `null` si se puede seguir con la ruta. */
    const saveTripForm = async (api: TripApi, patch: TripPatch): Promise<Attempt | null> => {
      const result = await patchTrip(api, patch);
      track(result, { kind: 'trip', patch });
      switch (result.kind) {
        case 'saved':
          rejectedTrip = null;
          commit({ version: result.version, tripBase: result.trip });
          return null;
        case 'conflict':
          return onConflict();
        case 'invalid':
          rejectedTrip = JSON.stringify(patch);
          commit({ tripFields: { ...get().tripFields, ...result.fields } });
          problem = result.message;
          return null;
        case 'unverified':
        case 'failed': {
          if (result.kind === 'failed' && result.retry !== undefined) {
            problem = NOT_SAVED;
            return { kind: 'retry', ...result.retry };
          }
          rejectedTrip = JSON.stringify(patch);
          problem = result.kind === 'failed' ? result.message : UNVERIFIED;
          commit({});
          return null;
        }
      }
    };

    /** Un guardado: los datos del viaje (PATCH) y luego la ruta (PUT), con la versión que deja el primero. */
    const attempt = async (): Promise<Attempt> => {
      if (services === null) return { kind: 'done' };
      // Si es un reintento, `failed` sigue hasta que entra: se anunciaría cada vez.
      set({ sending: true });
      problem = null;
      const { trip: patch, route: first } = outgoing(get());
      // Sin nada que se pueda reenviar, lo pendiente de confirmar se comprueba leyendo.
      let result: Attempt | null =
        candidates.length > 0 && patch === null && first === null
          ? ((await onConflict()) ?? { kind: 'done' })
          : patch === null
            ? null
            : await saveTripForm(services.trip, patch);
      if (result === null) {
        const { route } = outgoing(get());
        result = route === null ? { kind: 'done' } : await putRoute(services.itinerary, route);
      }
      if (get().saveStatus === 'conflict') set({ sending: false });
      else if (problem !== null) set({ sending: false, saveStatus: 'failed', saveMessage: problem });
      // Queda algo que el servidor ya rechazó y que no está en ningún campo: que entre el resto no lo arregla.
      else if (outgoing(get()).rejected) set({ sending: false, saveStatus: 'failed' });
      else set({ sending: false, saveStatus: 'idle', saveMessage: null });
      return result;
    };

    /** El viaje como está ahora en el servidor, o por qué no se ha podido leer. */
    const fetchCurrent = async (api: EditorServices) => {
      const failed = () => ({ kind: 'failed', message: NETWORK_ERROR }) as const;
      // Los datos primero: si alguien guarda entre las dos lecturas, su versión ya no vale y el siguiente guardado avisa.
      const trip = await api.trip.load().catch(failed);
      const route = trip.kind === 'failed' ? trip : await api.itinerary.load().catch(failed);
      if (trip.kind === 'failed' || route.kind === 'failed') return { kind: 'failed' as const, message: route.kind === 'failed' ? route.message : null };
      return { kind: 'loaded' as const, trip: trip.trip, route, version: trip.version };
    };
    type Current = Extract<Awaited<ReturnType<typeof fetchCurrent>>, { kind: 'loaded' }>;

    /** Para salir de un conflicto. Si no se puede leer, el conflicto sigue. */
    const readCurrent = async () => {
      if (services === null) return null;
      set({ saveStatus: 'reloading', saveMessage: null });
      const current = await fetchCurrent(services);
      if (current.kind === 'failed') {
        set({ saveStatus: 'conflict', saveMessage: current.message });
        return null;
      }
      rejectedRoute = null;
      rejectedTrip = null;
      return current;
    };

    /** Parte de lo que hay en el servidor y descarta el borrador. */
    const replaceWith = (current: Current) => {
      const draft = fromDocument(current.route.document);
      const { selectedStopId } = get();
      candidates = [];
      rejectedRoute = null;
      rejectedTrip = null;
      adopt({
        unconfirmed: false,
        draft,
        saved: draft,
        version: current.version,
        tripBase: current.trip,
        tripValues: formValues(current.trip),
        tripFields: {},
        serverErrors: [],
        // Se parte de otro borrador.
        removed: null,
        selectedStopId: allStops(draft).some((stop) => stop.id === selectedStopId) ? selectedStopId : null,
        placing: false,
        saveStatus: 'idle',
        saveMessage: null,
      });
    };

    /** Si no se puede saber, se queda lo que hubiera: la opción de restaurar no estorba al editor. */
    const refreshBackup = async () => {
      const savedAt = await services?.backup.find().catch(() => undefined);
      if (savedAt !== undefined && live) set({ backupSavedAt: savedAt });
    };

    const setRestore = (patch: Partial<RestoreState>) => {
      const { restore } = get();
      if (restore !== null) set({ restore: { ...restore, ...patch } });
    };

    /** El borrador tal como estaba al pedir la restauración. */
    let restoreBase: Pick<EditorState, 'draft' | 'tripValues'> = get();

    /** Algo ha entrado en el borrador durante la petición: no se descarta sin preguntar. */
    const changedSinceRestore = () => get().draft !== restoreBase.draft || get().tripValues !== restoreBase.tripValues;

    /** Restaurado en el servidor: se lee el resultado. Hasta que se lee, la versión vieja impide pisarlo. */
    const loadRestored = async (api: EditorServices) => {
      const current = await fetchCurrent(api);
      if (current.kind === 'failed') {
        setRestore({ phase: 'unloaded', message: RESTORE_UNLOADED });
        return;
      }
      if (changedSinceRestore()) {
        const omitted = get().restore?.omittedPhotos ?? 0;
        set({ restore: null });
        commit({ saveStatus: 'conflict', saveMessage: omitted === 0 ? RESTORED_MEANWHILE : `${RESTORED_MEANWHILE} ${omittedPhotosText(omitted)}` });
        return;
      }
      replaceWith(current);
      setRestore({ phase: 'done', message: null });
      void refreshBackup();
    };

    const sendRestore = async (api: EditorServices) => {
      // El conflicto del guardado ya pregunta qué hacer.
      if (get().saveStatus === 'conflict') {
        set({ restore: null });
        return;
      }
      // Restaurar descartaría lo que no ha llegado al servidor, y eso no está en ninguna copia.
      if (hasUnsaved(get())) {
        setRestore({ phase: 'failed', message: RESTORE_UNSAVED });
        return;
      }
      let result: RestoreResult;
      const sent = get().version;
      restoreBase = get();
      try {
        result = await api.backup.restore(sent);
      } catch {
        result = { kind: 'failed', message: RESTORE_UNKNOWN, unknown: true };
      }
      switch (result.kind) {
        case 'restored':
          setRestore({ omittedPhotos: result.omittedPhotos, maybeRestored: false });
          await loadRestored(api);
          return;
        case 'conflict': {
          if (get().restore?.maybeRestored !== true) {
            set({ restore: null });
            commit({ saveStatus: 'conflict', saveMessage: 'No se ha restaurado nada.' });
            return;
          }
          const current = await fetchCurrent(api);
          if (current.kind === 'failed') setRestore({ phase: 'failed', message: RESTORE_UNKNOWN });
          else if (changedSinceRestore()) {
            set({ restore: null });
            commit({ saveStatus: 'conflict', saveMessage: WRITTEN_MEANWHILE });
          } else {
            replaceWith(current);
            setRestore({ phase: 'stopped', message: RESTORE_CHANGED, maybeRestored: false });
            void refreshBackup();
          }
          return;
        }
        case 'gone':
          set({ backupSavedAt: null });
          setRestore({ phase: 'stopped', message: RESTORE_GONE });
          return;
        case 'failed':
          if (result.unknown === true) set({ unsureRestoreVersion: sent });
          setRestore({ phase: 'failed', message: result.message, maybeRestored: get().restore?.maybeRestored === true || result.unknown === true });
      }
    };

    const autosave = createAutosave({
      clock,
      attempt,
      pending: () => services !== null && get().pending && get().saveStatus !== 'conflict',
    });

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

    /** Acepta una propuesta, con lo pendiente ya guardado, y deja el store con el resultado; devuelve cómo ha ido para que lo encadene la acción en bloque. */
    const acceptOne = async (api: ProposalsApi, proposalId: string, correction: Correction | undefined): Promise<Outcome> => {
      if (get().proposals.busyId !== null) return 'skipped';
      setProposals({ busyId: proposalId, notice: null });
      return autosave.exclusive(() => sendAccept(api, proposalId, correction));
    };

    const sendAccept = async (api: ProposalsApi, proposalId: string, correction: Correction | undefined): Promise<Outcome> => {
      const { version, proposals } = get();
      if (get().saveStatus === 'conflict') {
        setProposals({ busyId: null });
        return 'skipped';
      }
      if (get().pending) {
        failProposal(proposalId, { fields: {}, general: [SAVE_FIRST] });
        return 'failed';
      }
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
          // El documento y el ETag nuevos, sin recargar; lo que siga sin guardar no se pisa.
          const { dirty, draft } = get();
          const next = fromDocument(result.document);
          const saved = { chapters: next.chapters.map((chapter) => ({ ...draft.chapters.find(({ id }) => id === chapter.id), ...chapter })) };
          rejectedRoute = null;
          adopt({ saved, version: result.version, draft: dirty ? withAcceptedStop(draft, result.document, result.stopId) : saved });
          get().selectStop(result.stopId);
          batchSeq += 1;
          const { batch } = get().proposals;
          setProposals({ busyId: null, ...(batch === null ? {} : { batch: withStatus(batch, proposalId, 'ACCEPTED') }) });
          return 'accepted';
        }
        case 'conflict':
          // Con cambios propios se usa el conflicto del guardado, que deja elegir; sin ellos, solo recargar.
          if (hasUnsaved(get())) set({ saveStatus: 'conflict' });
          setProposals({ busyId: null, conflict: !hasUnsaved(get()) });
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

    const initial = fromDocument(doc);

    return {
      draft: initial,
      saved: initial,
      legs: { byStop: legs, keys: legKeys(initial) },
      version,
      dirty: false,
      pending: false,
      sending: false,
      unconfirmed: false,
      incomplete: false,
      selectedStopId: null,
      serverErrors: [],
      saveStatus: 'idle',
      saveMessage: null,
      tripStatus: 'idle',
      tripFields: {},
      tripMessage: null,
      visibilityUnknown: false,
      tripBase: trip,
      tripValues: formValues(trip ?? EMPTY_TRIP),
      tripRevealErrors: false,
      pendingDay: null,
      backupSavedAt: null,
      restore: null,
      uploads: 0,
      unsureRestoreVersion: null,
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
      reloadAfterProposalConflict: async () => {
        setProposals({ conflict: false });
        // Si entretanto hay cambios propios, no se descartan sin avisar: conflicto del guardado, con sus dos salidas.
        if (hasUnsaved(get())) set({ saveStatus: 'conflict' });
        else await get().reloadSaved();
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

      saveTripDetails: async (patch) => {
        if (services === null || get().tripStatus === 'saving') return null;
        set({ tripStatus: 'saving', tripMessage: null });
        return autosave.exclusive(async () => {
          if (get().saveStatus === 'conflict') {
            // El conflicto puede ser la propia retirada: que se vea el motivo.
            if (patch.visibility !== undefined) await learnWithdrawal();
            set({ tripStatus: 'idle' });
            return null;
          }
          if (get().pending) {
            set({ tripStatus: 'failed', tripMessage: SAVE_FIRST });
            return null;
          }
          let result = await patchTrip(services.trip, patch);
          // La API comprueba la versión antes que la retirada: el 412 puede ser por eso.
          if (result.kind === 'conflict' && patch.visibility !== undefined && (await learnWithdrawal())) {
            set({ tripStatus: 'idle' });
            return null;
          }
          // El 412 puede ser de un cambio anterior que sí había entrado: se adopta y se vuelve a pedir.
          if (result.kind === 'conflict' && lost.length > 0) {
            const outcome = await onConflict();
            problem = null;
            if (outcome !== null) {
              set(outcome.kind === 'retry' ? { tripStatus: 'failed', tripMessage: NETWORK_ERROR } : { tripStatus: 'idle' });
              return null;
            }
            result = await patchTrip(services.trip, patch);
          }
          switch (result.kind) {
            case 'saved':
              commit({ version: result.version, tripBase: result.trip, tripStatus: 'idle' });
              return result.trip;
            case 'conflict':
              commit({ saveStatus: 'conflict', saveMessage: null, tripStatus: 'idle' });
              return null;
            case 'unverified':
              set({ tripStatus: 'unverified', tripMessage: UNVERIFIED });
              return null;
            case 'invalid':
              set({ tripStatus: 'failed', tripMessage: result.message ?? Object.values(result.fields)[0] ?? 'No se ha podido cambiar.' });
              return null;
            case 'failed': {
              if (result.unknown === true && patch.visibility !== undefined) {
                lost.push({ kind: 'trip', patch });
                await verifyVisibility();
                const { tripBase, visibilityUnknown } = get();
                if (!visibilityUnknown && tripBase?.visibility === patch.visibility) {
                  set({ tripStatus: 'idle' });
                  return tripBase;
                }
              }
              set({ tripStatus: 'failed', tripMessage: get().visibilityUnknown ? null : result.message });
              return null;
            }
          }
        });
      },

      checkVisibility: async () => {
        if (!get().visibilityUnknown || get().tripStatus === 'saving') return;
        set({ tripStatus: 'saving', tripMessage: null });
        await autosave.exclusive(async () => {
          if (get().saveStatus !== 'conflict') await verifyVisibility();
        });
        set({ tripStatus: 'idle' });
      },

      // Sin guardar antes: lo pendiente chocaría con la retirada antes de saber que la hay.
      checkWithdrawal: () =>
        autosave.lock(async () => {
          await learnWithdrawal();
        }),

      connect: () => {
        live = true;
        const disconnect = autosave.connect();
        void refreshBackup();
        return () => {
          live = false;
          disconnect();
          legsPoll.stop();
        };
      },
      flush: () => autosave.flush(),
      retrySave: () => {
        rejectedRoute = null;
        rejectedTrip = null;
        commit(autosave.retry() ? { saveStatus: 'idle' } : {});
      },

      setTripValue: (key, value) => {
        const { tripValues, tripFields } = get();
        const { [key]: _cleared, ...fields } = tripFields;
        commit({ tripValues: { ...tripValues, [key]: value }, tripFields: fields });
        get().touch(TRIP_TOUCH_ID, key);
      },

      reloadSaved: () => {
        const before = get();
        return autosave.lock(async () => {
          const current = await readCurrent();
          if (current === null) return;
          if (get().draft !== before.draft || get().tripValues !== before.tripValues) {
            // Al pedir la recarga, esto no estaba: no se descarta sin preguntar.
            commit({ saveStatus: 'conflict', saveMessage: WRITTEN_MEANWHILE });
            return;
          }
          replaceWith(current);
          void refreshBackup();
        });
      },

      overwrite: async () => {
        await autosave.lock(async () => {
          const current = await readCurrent();
          if (current === null) return;
          const { draft, dirty, removed, tripBase, tripValues } = get();
          const saved = fromDocument(current.route.document);
          // Lo deshecho sin confirmar también es un cambio propio: se sobrescribe con ello.
          const resend = candidates.some(({ kind }) => kind === 'route');
          const unsure = tripBase === null ? {} : unconfirmedFields(candidates, tripBase);
          candidates = [];
          adopt({
            unconfirmed: false,
            removed: removedFrom(removed, current.route.document),
            // Un capítulo borrado en el servidor ya no se puede enviar con su id: se crea de nuevo.
            // Si aquí no se ha tocado la ruta, se queda la de allí.
            draft: dirty || resend ? markMissingChaptersNew(draft, current.route.document) : saved,
            saved,
            version: current.version,
            tripBase: current.trip,
            tripValues: tripBase === null ? formValues(current.trip) : rebaseTripValues(tripBase, tripValues, current.trip, unsure),
            saveStatus: 'idle',
            saveMessage: null,
          });
          void refreshBackup();
        });
        await autosave.flush();
      },

      openRestore: () => {
        const savedAt = get().backupSavedAt;
        if (savedAt !== null) set({ restore: { phase: 'confirm', savedAt, message: null, omittedPhotos: 0, maybeRestored: get().unsureRestoreVersion === get().version } });
      },

      confirmRestore: async () => {
        const phase = get().restore?.phase;
        if (services === null || (phase !== 'confirm' && phase !== 'failed' && phase !== 'unloaded')) return;
        if (phase !== 'unloaded' && get().uploads > 0) return;
        // Antes de esperar a nada: una segunda pulsación ya lo ve.
        setRestore({ phase: 'busy' });
        if (phase === 'unloaded') await autosave.lock(() => loadRestored(services));
        else await autosave.exclusive(() => sendRestore(services));
      },

      startUpload: () => {
        set({ uploads: get().uploads + 1 });
        return () => set({ uploads: get().uploads - 1 });
      },

      closeRestore: async () => {
        const { restore } = get();
        if (restore === null || restore.phase === 'busy' || restore.phase === 'unloaded') return;
        set({ restore: null });
        if (services === null || !restore.maybeRestored) return;
        // Si el intento sin respuesta sí entró, lo que se ve está viejo.
        await autosave.lock(async () => {
          const current = await fetchCurrent(services);
          if (current.kind === 'loaded' && current.version !== get().version && !hasUnsaved(get())) replaceWith(current);
        });
        void refreshBackup();
      },

      revealFirstError: () => {
        const { draft, serverErrors } = get();
        set({ revealErrors: true, tripRevealErrors: true });
        const first = firstError(draft, locatedErrors(draft, serverErrors));
        if (first !== null && first.stopId !== null) set({ selectedStopId: first.stopId });
        return first;
      },
    };
  });
}
