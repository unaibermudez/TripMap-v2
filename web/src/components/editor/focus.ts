import { flushSync } from 'react-dom';

/** Desde este ancho el editor va en dos columnas y enfocar el buscador no saca un teclado en pantalla. */
const WIDE = '(min-width: 48rem)';
export const isWideScreen = () => window.matchMedia(WIDE).matches;

/**
 * Hace un cambio que puede mover de sitio la fila de `element` y le devuelve el
 * foco, que el navegador pierde al mover el nodo. Si ha quedado desactivado
 * («Subir» en la primera), el foco se queda en su grupo.
 */
export function keepFocus(element: HTMLElement, change: () => void): void {
  flushSync(change);
  if (element.matches(':disabled')) element.closest<HTMLElement>('[role="group"][tabindex]')?.focus();
  else element.focus();
}
