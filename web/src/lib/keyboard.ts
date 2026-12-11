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
  state: { isGalleryOpen: boolean; isOverview: boolean },
): KeyAction | null {
  // Con modificadores son atajos del navegador (Alt+← es «atrás»).
  if (event.altKey || event.ctrlKey || event.metaKey) return null;

  if (state.isGalleryOpen) {
    if (event.key === 'ArrowRight') return 'nextPhoto';
    if (event.key === 'ArrowLeft') return 'prevPhoto';
    if (event.key === 'Escape') return 'closeGallery';
    return null;
  }

  if (event.key === 'ArrowRight') return 'next';
  if (event.key === 'ArrowLeft') return 'prev';
  if (event.key === 'Escape' && state.isOverview) return 'exitOverview';
  return null;
}
