import { useRef, type MouseEvent, type PointerEvent } from 'react';
import { snapSheet, viewerHeight, sheetFullHeight, type SheetSize } from '@/lib/layout';

/** Lo que tiene que moverse el dedo para que un toque cuente como arrastre. */
const DRAG_THRESHOLD_PX = 4;

interface Drag {
  pointerId: number;
  startY: number;
  startHeight: number;
  moved: boolean;
}

interface SheetDrag {
  /** La altura de la que se parte. */
  height: () => number;
  /** La altura de la hoja recogida. */
  closedHeight: number;
  /** Altura mientras se arrastra; la guarda `App`, que de ella saca `--sheet-h`. */
  onDragHeight: (height: number | null) => void;
  onSnap: (size: SheetSize) => void;
}

/**
 * Los manejadores de la cabecera de una hoja que se arrastra: mientras dura, la
 * altura sigue al dedo y al soltar encaja en media, completa o recogida, que es
 * lo único que va al store.
 */
export function useSheetDrag({ height, closedHeight, onDragHeight, onSnap }: SheetDrag) {
  const drag = useRef<Drag | null>(null);
  // El `click` que sigue al `pointerup` de un arrastre con ratón no debe hacer
  // nada. Con el dedo ese `click` no llega, así que se olvida en el siguiente
  // `pointerdown`.
  const swallowClick = useRef(false);

  const heightAt = (current: Drag, clientY: number): number =>
    Math.min(sheetFullHeight(viewerHeight()), Math.max(0, current.startHeight - (clientY - current.startY)));

  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      swallowClick.current = false;
      if (!event.isPrimary || event.button !== 0) return;
      // Captura en lo que se ha tocado: el asa está en el borde de la hoja y el
      // primer movimiento ya se sale de ella, y el `click` de un botón sigue
      // llegando al botón.
      (event.target as Element).setPointerCapture(event.pointerId);
      drag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: height(), moved: false };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      if (current === null || current.pointerId !== event.pointerId) return;
      if (!current.moved) {
        if (Math.abs(event.clientY - current.startY) < DRAG_THRESHOLD_PX) return;
        current.moved = true;
      }
      onDragHeight(heightAt(current, event.clientY));
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      if (current === null || current.pointerId !== event.pointerId) return;
      drag.current = null;
      if (!current.moved) return;

      swallowClick.current = true;
      onDragHeight(null);
      onSnap(snapSheet(heightAt(current, event.clientY), viewerHeight(), closedHeight));
    },
    // El sistema se ha quedado el gesto (una llamada): la hoja vuelve a donde
    // estaba.
    onPointerCancel: () => {
      drag.current = null;
      onDragHeight(null);
    },
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      // `detail` 0 es un click de teclado (Intro, espacio): siempre vale.
      if (swallowClick.current && event.detail !== 0) event.stopPropagation();
      swallowClick.current = false;
    },
  };
}
