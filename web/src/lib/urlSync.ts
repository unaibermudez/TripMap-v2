import type { TripState, TripStore } from '@/lib/store';

/** La URL lleva el id de la parada, nunca el índice (§3.2). */
export const STOP_PARAM = 'stop';

export function readStopId(search: string): string | null {
  const value = new URLSearchParams(search).get(STOP_PARAM);
  return value === null || value === '' ? null : value;
}

/** La misma query con `stop` puesto o quitado; el resto de parámetros se conserva. */
export function withStopId(search: string, stopId: string | null): string {
  const params = new URLSearchParams(search);
  if (stopId === null) params.delete(STOP_PARAM);
  else params.set(STOP_PARAM, stopId);

  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/**
 * Lo que está abierto encima del visor, de abajo arriba. Cada cosa ocupa una
 * entrada propia del historial, con la misma URL, para que «atrás» la cierre.
 */
export type Layer = 'sheet' | 'end' | 'gallery' | 'search';

/** `hasSheet`: la hoja de la parada solo existe en móvil; en escritorio es el panel, que no se cierra. */
export function openLayers(state: TripState, hasSheet: boolean): Layer[] {
  const layers: Layer[] = [];
  if (hasSheet && state.isPanelOpen && !state.isOverview) layers.push('sheet');
  if (state.ending !== null) layers.push('end');
  if (state.isGalleryOpen) layers.push('gallery');
  if (state.isSearchOpen) layers.push('search');
  return layers;
}

interface EntryState {
  layers?: Layer[];
  /** La URL de la entrada anterior, en las que añade una navegación. */
  from?: string;
}

const entryState = (): EntryState => (window.history.state ?? {}) as EntryState;

const CLOSE: Record<Layer, (state: TripState) => void> = {
  sheet: (state) => state.togglePanel(),
  end: (state) => state.exitOverview(),
  gallery: (state) => state.closeGallery(),
  search: (state) => state.closeSearch(),
};

const OPEN: Record<Layer, (state: TripState) => void> = {
  sheet: (state) => state.openStory(),
  end: (state) => state.showEnding(),
  gallery: (state) => state.openGallery(),
  search: (state) => state.openSearch(),
};

/**
 * Los retrocesos propios que aún no han llegado (`history.go` es asíncrono), con
 * si hay que añadir entrada al llegar. Va por store para que sobreviva a
 * desconectar y volver a conectar mientras tanto.
 */
const travels = new WeakMap<TripStore, { navigated: boolean; leaving?: string | undefined }>();

/**
 * Conecta el store con el historial en los dos sentidos (§3.2). La URL lleva
 * `?stop=<id>`: la navegación empuja una entrada y «atrás» vuelve a la parada de
 * la anterior. Con algo abierto encima (`openLayers`), «atrás» solo lo cierra,
 * de arriba abajo, y cambiar de parada sustituye la entrada.
 *
 * Devuelve la función que deshace la conexión.
 */
export function syncStoreWithUrl(store: TripStore, isMobile: () => boolean = () => false): () => void {
  // Mientras se aplica lo que dice el historial no se vuelve a escribir en él.
  let applying = false;

  const apply = (change: () => void): void => {
    applying = true;
    try {
      change();
    } finally {
      applying = false;
    }
  };

  const currentUrl = (): string =>
    `${window.location.pathname}${window.location.search}${window.location.hash}`;

  const urlWith = (stopId: string | null): string =>
    `${window.location.pathname}${withStopId(window.location.search, stopId)}${window.location.hash}`;

  const storeUrl = (): string => {
    const { isIntro, trip, currentStopIndex } = store.getState();
    return urlWith(isIntro ? null : (trip.stops[currentStopIndex]?.id ?? null));
  };

  const wanted = (): Layer[] => openLayers(store.getState(), isMobile());

  const indexOfId = (stopId: string | null): number =>
    stopId === null ? -1 : store.getState().trip.stops.findIndex((stop) => stop.id === stopId);

  // Un id que no existe cae a la primera parada (§3.2).
  const applyIndex = (index: number): void => apply(() => store.getState().goToStop(Math.max(index, 0)));

  const travel = (delta: number, navigated: boolean, leaving?: string): void => {
    travels.set(store, { navigated, leaving });
    window.history.go(delta);
  };

  /** Deja el historial como dice el store. */
  const write = (navigated: boolean): void => {
    const pending = travels.get(store);
    if (pending !== undefined) {
      pending.navigated ||= navigated;
      return;
    }
    const want = wanted();
    const have = entryState().layers ?? [];
    let kept = 0;
    while (kept < have.length && have[kept] === want[kept]) kept++;

    const url = storeUrl();
    if (have.length > kept) {
      if (navigated && store.getState().isIntro && url !== currentUrl()) {
        // La portada no gasta la entrada de la hoja: debajo quedaría la parada de cuando se abrió.
        travel(kept - have.length, navigated, currentUrl());
      } else if (navigated && have.length === 1 && want.length === 0 && url !== currentUrl()) {
        // Elegir otra parada desde lo único abierto gasta su entrada en ella.
        window.history.replaceState({ from: currentUrl() }, '', url);
      } else {
        // Cerrado desde la pantalla: se deshacen sus entradas.
        travel(kept - have.length, navigated);
      }
      return;
    }
    if (url !== currentUrl()) {
      if (navigated && have.length === 0) window.history.pushState({ from: currentUrl() }, '', url);
      else window.history.replaceState(window.history.state, '', url);
    }
    for (let depth = have.length + 1; depth <= want.length; depth++) {
      window.history.pushState({ ...entryState(), layers: want.slice(0, depth) }, '', url);
    }
  };

  /** Tras retroceder: la entrada a la que se llega se pone al día con el store. */
  const arrive = (navigated: boolean, leaving?: string): void => {
    // `leaving`: la parada que se deja al ir a la portada; la entrada de debajo pasa a ser la suya.
    if (leaving !== undefined) {
      // Si la anterior ya es esa parada, se retrocede hasta ella en vez de repetirla.
      if (entryState().from === leaving) {
        travel(-1, navigated);
        return;
      }
      window.history.replaceState(window.history.state, '', leaving);
    }
    write(navigated);
    // Si se ha cambiado de parada con la hoja abierta hasta la de la entrada
    // anterior, quedarían dos iguales y un «atrás» sin efecto.
    if (!travels.has(store) && wanted().length === 0 && entryState().from === currentUrl()) travel(-1, false);
  };

  const onPopState = (): void => {
    const pending = travels.get(store);
    if (pending !== undefined) {
      travels.delete(store);
      arrive(pending.navigated, pending.leaving);
      return;
    }
    const have = entryState().layers ?? [];
    const open = wanted();
    if (have.length < open.length) {
      // «Atrás» con algo abierto: se cierra lo de arriba y la parada no cambia.
      apply(() => {
        for (const layer of open.slice(have.length).reverse()) CLOSE[layer](store.getState());
      });
      arrive(false);
      return;
    }
    const stopId = readStopId(window.location.search);
    // Una entrada sin parada es la portada, si la app la tiene.
    if (stopId === null && store.getState().hasIntro) apply(() => store.getState().showIntro());
    else applyIndex(indexOfId(stopId));
    // «Adelante» hasta una entrada con algo abierto lo vuelve a abrir.
    apply(() => {
      for (const layer of have.slice(open.length)) OPEN[layer](store.getState());
    });
    // Si no se ha podido (una parada sin fotos), su entrada sobra.
    if (wanted().join() !== have.join()) write(false);
  };

  // Al pasar de móvil a escritorio (un giro) la hoja deja de contar.
  const onResize = (): void => write(false);

  const unsubscribe = store.subscribe((state, previous) => {
    if (applying) return;
    // Entrar o salir de la portada también es navegar, aunque no cambie la
    // parada: la portada no lleva `?stop=`.
    const navigated = state.currentStopIndex !== previous.currentStopIndex || state.isIntro !== previous.isIntro;
    const layered = openLayers(state, true).join() !== openLayers(previous, true).join();
    if (navigated || layered) write(navigated);
  });

  const initialId = readStopId(window.location.search);
  const initialIndex = indexOfId(initialId);
  // Sin parámetro, la app se queda como empieza: en la portada si la tiene.
  if (initialId !== null || !store.getState().isIntro) {
    applyIndex(initialIndex);
    // Un enlace o una recarga abren la parada ya puesta: no se viene de ninguna parte.
    store.getState().arrive();
  }
  if (initialId !== null && initialIndex === -1) {
    window.history.replaceState(window.history.state, '', urlWith(null));
  }

  window.addEventListener('popstate', onPopState);
  window.addEventListener('resize', onResize);

  // Recargada con algo abierto: ya no está, y sus entradas dejarían un «atrás»
  // sin efecto.
  const leftover = entryState().layers?.length ?? 0;
  if (leftover > 0 && !travels.has(store)) travel(-leftover, false);

  return () => {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('resize', onResize);
    unsubscribe();
  };
}
