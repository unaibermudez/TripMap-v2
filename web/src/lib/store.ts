import { createStore, type StoreApi } from 'zustand/vanilla';
import { ARRIVAL_FLIGHT_MS, ARRIVAL_PHOTO_MS, type Arrival } from '@/lib/arrival';
import { DEFAULT_BASEMAP_ID, type BasemapId } from '@/lib/basemap';
import { END_DRAW_MS, END_PHOTO_MS, END_ZOOM_MS, isEndingPlaying, type Ending } from '@/lib/ending';
import type { TripSheetSize } from '@/lib/layout';
import type { Chapter, Photo, Stop, Trip } from '@/lib/schema';

export interface TripState {
  /** El viaje ya validado. Constante durante toda la vida del store. */
  readonly trip: Trip;
  /** Metros por carretera del tramo que llega a cada parada, donde se saben. Constante. */
  readonly distances: Readonly<Record<string, number>>;
  /** La última parada vista, la de esta visita o la guardada en el navegador (`resume.ts`). */
  resumeStopId: string | null;
  /** Fuera de la portada sin haber elegido parada: la primera no se guarda como vista. */
  isStopUnpicked: boolean;
  /** Sin red, o con cargas que no llegan a su servidor (`connection.ts`). */
  isOffline: boolean;
  /** Cuántas fotos o teselas no se han podido pedir: cada una es motivo para comprobar la red. */
  loadFailures: number;
  /** Posición en `trip.stops`, que es el orden canónico del viaje (§2.7). */
  currentStopIndex: number;
  /** En camino a la parada actual o ya en ella (`arrival.ts`). */
  arrival: Arrival;
  /**
   * El final del viaje, o `null` fuera de él. Siempre con `isOverview` y en la
   * última parada: el mapa enseña el viaje entero y el panel, el cierre.
   */
  ending: Ending | null;
  /** Basemap elegido. El mapa lo lee de aquí como todo lo demás (§3.8). */
  basemapId: BasemapId;
  /**
   * Hoja inferior del panel desplegada. Solo la mira el móvil: en escritorio el
   * panel está siempre abierto (§3.6).
   */
  isPanelOpen: boolean;
  /** En escritorio, el panel izquierdo plegado. Dura lo que la visita: no va en la URL. */
  isPanelFolded: boolean;
  /** La hoja desplegada, a altura completa en vez de media. Falso si está recogida. */
  isSheetFull: boolean;
  /** Vista general del viaje entero en vez de la parada activa. */
  isOverview: boolean;
  /** En móvil, la altura de la hoja del viaje (portada y vista general). */
  tripSheet: TripSheetSize;
  /** El usuario ha movido el mapa y la parada (o el viaje entero) ya no está encuadrada. */
  isMapMoved: boolean;
  /** Cuenta las veces que se ha pedido volver a encuadrar: la cámara se mueve con cada una. */
  framingRequest: number;
  /** En móvil, la búsqueda de paradas a pantalla completa. */
  isSearchOpen: boolean;
  /**
   * La app se abre con portada (`createTripStore(trip, { intro: true })`). Lo
   * mira la URL: volver atrás hasta una entrada sin parada lleva a la portada.
   */
  readonly hasIntro: boolean;
  /**
   * Portada: la vista general con la presentación del viaje y «Empezar el
   * viaje». Siempre va con `isOverview` y la parada 0.
   */
  isIntro: boolean;
  /** Foto visible de la parada activa; vuelve a 0 al cambiar de parada. */
  photoIndex: number;
  /** Sentido del último cambio de parada: es a donde se precarga. */
  stopStep: Step;
  /** Sentido del último cambio de foto; en la galería se precarga hacia ahí. */
  photoStep: Step;
  /** Galería a pantalla completa abierta sobre las fotos de la parada activa. */
  isGalleryOpen: boolean;
  goToStop: (index: number) => void;
  /** Desde la última parada, pasa al final del viaje. */
  showEnding: () => void;
  /** Deja la llegada o el final terminados al instante: un toque, una tecla. */
  arrive: () => void;
  setOffline: (isOffline: boolean) => void;
  reportLoadFailure: () => void;
  setBasemap: (id: BasemapId) => void;
  next: () => void;
  prev: () => void;
  togglePanel: () => void;
  setPanelFolded: (isFolded: boolean) => void;
  /** Entre media altura y completa, con la hoja ya desplegada. */
  setSheetFull: (isFull: boolean) => void;
  setTripSheet: (size: TripSheetSize) => void;
  openSearch: () => void;
  closeSearch: () => void;
  /** Ir a una parada desde una lista: con su tarjeta, y cerrando la búsqueda. */
  pickStop: (index: number) => void;
  /** Entra en la vista general; si ya se está en ella, la vuelve a encuadrar. */
  showOverview: () => void;
  setMapMoved: (isMoved: boolean) => void;
  /** Vuelve a encuadrar la parada o, en la vista general, el viaje. */
  recenter: () => void;
  exitOverview: () => void;
  openStory: () => void;
  /** Sale de la portada a la primera parada. */
  startTrip: () => void;
  /** Vuelve a la portada, desde la primera parada. */
  showIntro: () => void;
  setPhoto: (index: number) => void;
  nextPhoto: () => void;
  prevPhoto: () => void;
  openGallery: (index?: number) => void;
  closeGallery: () => void;
  /** Con la galería abierta, pasa a la primera foto de la siguiente parada que tenga. */
  showNextStopPhotos: () => void;
}

export type TripStore = StoreApi<TripState>;

export type Step = 1 | -1;

const stepTo = (from: number, to: number): Step => (to < from ? -1 : 1);

/**
 * El estado central del que leen y en el que escriben mapa, días y panel
 * (§3). Todas las formas de navegar acaban en `goToStop`.
 *
 * Es una factoría en vez de un módulo con estado para poder montar un store
 * limpio por test; el visor crea uno por viaje en `TripStoreProvider`.
 */
export function createTripStore(
  trip: Trip,
  {
    intro = false,
    distances = {},
    resumeStopId = null,
    animates = () => false,
  }: {
    intro?: boolean;
    distances?: Readonly<Record<string, number>>;
    resumeStopId?: string | null;
    /** Si ir a otra parada se ve como un viaje; falso con movimiento reducido. */
    animates?: () => boolean;
  } = {},
): TripStore {
  const lastIndex = trip.stops.length - 1;

  const photoCount = (state: TripState): number =>
    trip.stops[state.currentStopIndex]?.photos.length ?? 0;

  /** `null` si la parada no tiene fotos o el índice no es un número. */
  const clampPhoto = (state: TripState, index: number): number | null => {
    const count = photoCount(state);
    if (count === 0 || !Number.isFinite(index)) return null;
    return Math.min(Math.max(Math.trunc(index), 0), count - 1);
  };

  // Un solo temporizador: cada paso cancela la llegada anterior y no se acumulan.
  let arrivalTimer: ReturnType<typeof setTimeout> | undefined;

  return createStore<TripState>()((set, get) => {
    /** Lo que cualquier cosa que no sea viajar hace con una llegada en marcha; también sale del final. */
    const landed = (): { arrival: Arrival; ending: null } => {
      clearTimeout(arrivalTimer);
      return { arrival: 'there', ending: null };
    };

    /** Se sale hacia otra parada: en camino y, pasado el vuelo, llegando. */
    const depart = (): { arrival: Arrival; ending: null } => {
      if (!animates()) return landed();
      clearTimeout(arrivalTimer);
      arrivalTimer = setTimeout(() => {
        set({ arrival: 'arriving' });
        arrivalTimer = setTimeout(() => set({ arrival: 'there' }), ARRIVAL_PHOTO_MS);
      }, ARRIVAL_FLIGHT_MS);
      return { arrival: 'travelling', ending: null };
    };

    /** El final por pasos; sin tramos que dibujar o sin movimiento, ya terminado. */
    const playEnding = (): { arrival: Arrival; ending: Ending } => {
      const { arrival } = landed();
      if (lastIndex === 0 || !animates()) return { arrival, ending: 'done' };
      const step = (ms: number, ending: Ending, then?: () => void): void => {
        arrivalTimer = setTimeout(() => {
          set({ ending });
          then?.();
        }, ms);
      };
      step(END_ZOOM_MS, 'drawing', () => step(END_DRAW_MS, 'revealing', () => step(END_PHOTO_MS, 'done')));
      return { arrival, ending: 'zooming' };
    };

    return {
    trip,
    distances,
    resumeStopId,
    isOffline: false,
    isStopUnpicked: false,
    loadFailures: 0,
    currentStopIndex: 0,
    arrival: 'there',
    ending: null,
    basemapId: DEFAULT_BASEMAP_ID,
    // Cerrada de entrada: en un móvil el mapa es lo primero que hay que ver.
    isPanelOpen: false,
    isPanelFolded: false,
    isSheetFull: false,
    isOverview: intro,
    tripSheet: 'half',
    isMapMoved: false,
    framingRequest: 0,
    isSearchOpen: false,
    hasIntro: intro,
    isIntro: intro,
    photoIndex: 0,
    stopStep: 1,
    photoStep: 1,
    isGalleryOpen: false,

    goToStop: (index) => {
      if (!Number.isFinite(index)) return;
      const target = Math.min(Math.max(Math.trunc(index), 0), lastIndex);
      // Sin cambio no se notifica: la capa de URL cuenta cada aviso como una
      // navegación y metería entradas de historial de más.
      if (target === get().currentStopIndex) {
        // Elegir la parada que ya está activa sí saca de la vista general (y de
        // la portada).
        if (get().isOverview || get().isStopUnpicked) {
          set({ isOverview: false, isIntro: false, isStopUnpicked: false, ...landed() });
        }
        return;
      }
      // Todo en un solo `set` para que nadie vea la foto o la galería de una
      // parada aplicadas a otra.
      set({
        currentStopIndex: target,
        stopStep: stepTo(get().currentStopIndex, target),
        photoIndex: 0,
        photoStep: 1,
        isGalleryOpen: false,
        isOverview: false,
        isIntro: false,
        isStopUnpicked: false,
        ...depart(),
      });
    },
    showEnding: () => {
      const { ending, currentStopIndex } = get();
      if (ending !== null || currentStopIndex !== lastIndex) return;
      set({
        isOverview: true,
        isIntro: false,
        isStopUnpicked: false,
        isPanelOpen: false,
        isPanelFolded: false,
        isSheetFull: false,
        isSearchOpen: false,
        isGalleryOpen: false,
        tripSheet: 'half',
        ...playEnding(),
      });
    },
    arrive: () => {
      const { arrival, ending } = get();
      if (isEndingPlaying(ending)) {
        clearTimeout(arrivalTimer);
        set({ ending: 'done' });
      } else if (arrival !== 'there') {
        clearTimeout(arrivalTimer);
        set({ arrival: 'there' });
      }
    },

    setOffline: (isOffline) => {
      if (isOffline !== get().isOffline) set({ isOffline });
    },
    reportLoadFailure: () => set({ loadFailures: get().loadFailures + 1 }),

    setBasemap: (id) => {
      // Repetir el basemap activo haría que el mapa recargara el style entero,
      // que es lo único que escucha este trozo de estado.
      if (id === get().basemapId) return;
      // El style nuevo empezaría el dibujo del final otra vez y el temporizador
      // lo cortaría a medias: sale ya terminado.
      if (isEndingPlaying(get().ending)) get().arrive();
      set({ basemapId: id });
    },

    // Desde la portada, «siguiente» es empezar por la primera parada, no
    // saltársela; «anterior» no tiene a dónde ir.
    next: () => {
      const { ending, isIntro, isOverview, isStopUnpicked, currentStopIndex } = get();
      if (ending !== null) return;
      if (isIntro) get().startTrip();
      // Desde la última parada, lo que viene es el final; desde la vista general,
      // antes se vuelve a ella.
      else if (!isOverview && !isStopUnpicked && currentStopIndex === lastIndex) get().showEnding();
      else get().goToStop(currentStopIndex + 1);
    },
    prev: () => {
      if (get().ending !== null) get().exitOverview();
      else if (!get().isIntro) get().goToStop(get().currentStopIndex - 1);
    },

    togglePanel: () => set({ isPanelOpen: !get().isPanelOpen, isSheetFull: false }),
    setPanelFolded: (isFolded) => {
      if (isFolded !== get().isPanelFolded) set({ isPanelFolded: isFolded });
    },
    setSheetFull: (isFull) => {
      if (get().isPanelOpen && isFull !== get().isSheetFull) set({ isSheetFull: isFull });
    },

    setTripSheet: (size) => {
      if (size !== get().tripSheet) set({ tripSheet: size });
    },
    openSearch: () => {
      if (!get().isSearchOpen) set({ isSearchOpen: true });
    },
    closeSearch: () => {
      if (get().isSearchOpen) set({ isSearchOpen: false });
    },
    pickStop: (index) => {
      if (trip.stops[index] === undefined) return;
      // En un solo `set`: la URL tiene que ver a la vez la parada y el cierre.
      set({
        currentStopIndex: index,
        ...(index === get().currentStopIndex
          ? landed()
          : { photoIndex: 0, photoStep: 1, stopStep: stepTo(get().currentStopIndex, index), ...depart() }),
        isOverview: false,
        isIntro: false,
        isStopUnpicked: false,
        isPanelOpen: false,
        isSheetFull: false,
        isSearchOpen: false,
      });
    },

    showOverview: () => {
      const { isOverview, isPanelOpen, ending } = get();
      if (isOverview && !isPanelOpen && ending === null) {
        get().recenter();
        return;
      }
      // La hoja móvil se recoge para que se vea el viaje entero.
      set({ isOverview: true, isPanelOpen: false, isSheetFull: false, tripSheet: 'half', ...landed() });
    },
    setMapMoved: (isMoved) => {
      if (isMoved !== get().isMapMoved) set({ isMapMoved: isMoved });
    },
    recenter: () => set({ isMapMoved: false, framingRequest: get().framingRequest + 1 }),
    exitOverview: () => {
      const { isOverview, isIntro } = get();
      if (isOverview) set({ isOverview: false, isIntro: false, ...(isIntro ? { isStopUnpicked: true } : {}), ...landed() });
    },
    openStory: () => {
      const { isOverview, isPanelOpen } = get();
      if (!isOverview && isPanelOpen) return;
      // Lo que pide la ficha de la vista general: volver a la parada con su
      // relato a la vista. En móvil eso es desplegar la hoja; en escritorio la
      // hoja no se mira y basta con salir de la vista general.
      set({ isOverview: false, isIntro: false, isPanelOpen: true, ...landed() });
    },

    startTrip: () => {
      if (!get().isIntro) return;
      set({ isIntro: false, isOverview: false, isStopUnpicked: false, ...depart() });
    },
    showIntro: () => {
      if (get().isIntro) return;
      set({
        isIntro: true,
        isOverview: true,
        isPanelOpen: false,
        isSheetFull: false,
        tripSheet: 'half',
        currentStopIndex: 0,
        stopStep: 1,
        photoIndex: 0,
        photoStep: 1,
        isGalleryOpen: false,
        ...landed(),
      });
    },

    setPhoto: (index) => {
      const target = clampPhoto(get(), index);
      if (target === null || target === get().photoIndex) return;
      set({ photoIndex: target, photoStep: stepTo(get().photoIndex, target) });
    },
    nextPhoto: () => get().setPhoto(get().photoIndex + 1),
    prevPhoto: () => get().setPhoto(get().photoIndex - 1),

    openGallery: (index) => {
      const state = get();
      if (photoCount(state) === 0) return;
      const target = index === undefined ? null : clampPhoto(state, index);
      const photoIndex = target ?? state.photoIndex;
      if (state.isGalleryOpen && photoIndex === state.photoIndex) return;
      set({ isGalleryOpen: true, photoIndex, ...(state.isGalleryOpen ? {} : { photoStep: 1 }), ...landed() });
    },
    closeGallery: () => {
      if (get().isGalleryOpen) set({ isGalleryOpen: false });
    },
    showNextStopPhotos: () => {
      const target = selectNextPhotoStopIndex(get());
      if (!get().isGalleryOpen || target === null) return;
      set({ currentStopIndex: target, stopStep: 1, photoIndex: 0, photoStep: 1, ...landed() });
    },
    };
  });
}

function invariant(message: string): never {
  throw new Error(`${message} El store no puede llegar a este estado.`);
}

export function selectCurrentStop(state: TripState): Stop {
  const stop = state.trip.stops[state.currentStopIndex];
  if (stop === undefined) invariant(`No hay parada en el índice ${state.currentStopIndex}.`);
  return stop;
}

/**
 * La parada a la que ofrecer seguir desde la portada, o `null`: la guardada, si
 * aún existe y no es la primera, que ya es a donde lleva «Empezar el viaje».
 */
export function selectSavedStopIndex({ trip, isIntro, resumeStopId }: TripState): number | null {
  if (!isIntro) return null;
  const index = trip.stops.findIndex((stop) => stop.id === resumeStopId);
  return index > 0 ? index : null;
}

/** La siguiente parada con fotos, o `null` si no queda ninguna. */
export function selectNextPhotoStopIndex(state: Pick<TripState, 'trip' | 'currentStopIndex'>): number | null {
  const index = state.trip.stops.findIndex((stop, i) => i > state.currentStopIndex && stop.photos.length > 0);
  return index === -1 ? null : index;
}

/** La foto visible de la parada activa, o `null` si la parada no tiene fotos. */
export function selectCurrentPhoto(state: TripState): Photo | null {
  return selectCurrentStop(state).photos[state.photoIndex] ?? null;
}

/** El capítulo activo se deriva de la parada activa, no se guarda aparte (§3). */
export function selectCurrentChapter(state: TripState): Chapter {
  const { chapterId } = selectCurrentStop(state);
  const chapter = state.trip.chapters.find((candidate) => candidate.id === chapterId);
  if (chapter === undefined) invariant(`La parada activa apunta al capítulo "${chapterId}".`);
  return chapter;
}
