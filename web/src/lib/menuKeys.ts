/**
 * Qué hace una tecla dentro de un menú de botón: el índice al que mover el foco
 * (con vuelta al principio y al final), `'close'` o `null` si no es suya.
 */
export function menuKeyTarget(key: string, index: number, count: number): number | 'close' | null {
  if (count <= 0) return key === 'Escape' || key === 'Tab' ? 'close' : null;
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'Escape':
    case 'Tab':
      return 'close';
    default:
      return null;
  }
}
