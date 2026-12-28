type KeyAction = 'next' | 'prev' | 'nextPhoto' | 'prevPhoto' | 'closeGallery' | 'exitOverview';

/** Lo que el teclado necesita de un `KeyboardEvent`, para poder testearlo sin DOM. */
export interface KeyInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/**
 * La acción del store que corresponde a una tecla, o `null` si no hay ninguna.
 * Con la galería abierta las flechas cambian de foto en vez de parada y Esc la
 * cierra; sin ella, Esc sale de la vista general.
 */
export function keyAction(
  event: KeyInput,
  state: { isGalleryOpen: boolean; isOverview: boolean; isIntro?: boolean; isSearchOpen?: boolean },
): KeyAction | null {
  // Con modificadores son atajos del navegador (Alt+← es «atrás»).
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  // En la búsqueda las flechas mueven el cursor del campo, y Esc es del diálogo.
  if (state.isSearchOpen === true) return null;

  if (state.isGalleryOpen) {
    if (event.key === 'ArrowRight') return 'nextPhoto';
    if (event.key === 'ArrowLeft') return 'prevPhoto';
    if (event.key === 'Escape') return 'closeGallery';
    return null;
  }

  if (event.key === 'ArrowRight') return 'next';
  if (event.key === 'ArrowLeft') return 'prev';
  // En la portada Esc no hace nada: salir de ella es empezar el viaje, y eso
  // se pide con → o con el botón.
  if (event.key === 'Escape' && state.isOverview && state.isIntro !== true) return 'exitOverview';
  return null;
}

/** Lo que avanza una flecha al desplazar el panel. */
const LINE_SCROLL = 40;

/**
 * Cuánto desplazan el panel de escritorio las flechas arriba y abajo y
 * Re/AvPág, o `null` si la tecla no es suya. `page` es el alto a la vista.
 */
export function panelScroll(event: KeyInput, page: number): number | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.key === 'ArrowUp') return -LINE_SCROLL;
  if (event.key === 'ArrowDown') return LINE_SCROLL;
  if (event.key === 'PageUp') return -page * 0.85;
  if (event.key === 'PageDown') return page * 0.85;
  return null;
}
