import type { TripStore } from '@/lib/store';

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
 * Conecta el store con `?stop=<id>` en los dos sentidos (§3.2): la navegación
 * discreta empuja al historial, el arrastre de la timeline no, y el botón de
 * atrás vuelve a la parada de la entrada anterior.
 *
 * Devuelve la función que deshace la conexión.
 */
export function syncStoreWithUrl(store: TripStore): () => void {
  // Mientras se aplica lo que dice la URL no se vuelve a escribir en ella.
  let applyingUrl = false;
  // URL de antes de empezar a arrastrar, para poder devolvérsela al historial.
  let scrubStartUrl: string | null = null;

  const currentUrl = (): string =>
    `${window.location.pathname}${window.location.search}${window.location.hash}`;

  const urlWith = (stopId: string | null): string =>
    `${window.location.pathname}${withStopId(window.location.search, stopId)}${window.location.hash}`;

  const idAt = (index: number): string | null => store.getState().trip.stops[index]?.id ?? null;

  const indexOfId = (stopId: string | null): number =>
    stopId === null ? -1 : store.getState().trip.stops.findIndex((stop) => stop.id === stopId);

  const applyIndex = (index: number): void => {
    applyingUrl = true;
    try {
      // Un id que no existe cae a la primera parada (§3.2).
      store.getState().goToStop(index === -1 ? 0 : index);
    } finally {
      applyingUrl = false;
    }
  };

  // La búsqueda abierta ocupa una entrada propia del historial, con la misma
  // URL, para que «atrás» la cierre. Al cerrarla desde la pantalla hay que
  // deshacerla, y ese `popstate` no es una navegación.
  let skipPop = false;

  const onPopState = (): void => {
    if (skipPop) {
      skipPop = false;
      return;
    }
    if (store.getState().isSearchOpen) {
      applyingUrl = true;
      try {
        store.getState().closeSearch();
      } finally {
        applyingUrl = false;
      }
      return;
    }
    const stopId = readStopId(window.location.search);
    // Una entrada sin parada es la portada, si la app la tiene.
    if (stopId === null && store.getState().hasIntro) {
      applyingUrl = true;
      try {
        store.getState().showIntro();
      } finally {
        applyingUrl = false;
      }
      return;
    }
    applyIndex(indexOfId(stopId));
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (applyingUrl) return;

    if (state.isSearchOpen !== previous.isSearchOpen) {
      if (state.isSearchOpen) {
        window.history.pushState({ search: true }, '', currentUrl());
        return;
      }
      const target = urlWith(state.isIntro ? null : idAt(state.currentStopIndex));
      // Elegir otra parada gasta la entrada de la búsqueda en ella.
      if (target !== currentUrl()) window.history.replaceState(null, '', target);
      else {
        skipPop = true;
        window.history.back();
      }
      return;
    }

    const moved = state.currentStopIndex !== previous.currentStopIndex;
    const released = previous.isScrubbing && !state.isScrubbing;
    // Entrar o salir de la portada también es navegar, aunque no cambie la
    // parada: la portada no lleva `?stop=`.
    const introChanged = state.isIntro !== previous.isIntro;
    if (!moved && !released && !introChanged) return;

    const url = urlWith(state.isIntro ? null : idAt(state.currentStopIndex));

    if (released) {
      const start = scrubStartUrl;
      scrubStartUrl = null;
      // `scrubStartUrl` solo se rellena si el cursor llegó a moverse.
      if (start === null || start === url) return;
      // El arrastre ha ido pisando la entrada actual: se le devuelve su URL y
      // se empuja la parada final, que es la única que deja rastro.
      window.history.replaceState(null, '', start);
      window.history.pushState(null, '', url);
      return;
    }

    if (state.isScrubbing) {
      scrubStartUrl ??= currentUrl();
      window.history.replaceState(null, '', url);
      return;
    }

    if (url === currentUrl()) return;
    window.history.pushState(null, '', url);
  });

  const initialId = readStopId(window.location.search);
  const initialIndex = indexOfId(initialId);
  // Sin parámetro, la app se queda como empieza: en la portada si la tiene.
  if (initialId !== null || !store.getState().isIntro) applyIndex(initialIndex);
  if (initialId !== null && initialIndex === -1) {
    window.history.replaceState(null, '', urlWith(null));
  }

  window.addEventListener('popstate', onPopState);

  // Recargada con la búsqueda abierta: su entrada ya no tiene nada que cerrar y
  // dejaría un «atrás» sin efecto. Se desmarca antes de volver, para que un
  // segundo montaje no retroceda otra vez.
  if (window.history.state?.search === true) {
    window.history.replaceState(null, '', currentUrl());
    skipPop = true;
    window.history.back();
  }

  return () => {
    window.removeEventListener('popstate', onPopState);
    unsubscribe();
  };
}
