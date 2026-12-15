import { useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { STOP_PANEL_CONTENT_ID } from '@/components/StopPanel';
import type { TripStore } from '@/lib/store';
import { sheetHalfHeight, sheetHeight, snapSheetOpen, SHEET_COLLAPSED_HEIGHT, viewerHeight } from '@/lib/layout';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/** Lo que tiene que moverse el dedo para que un toque cuente como arrastre. */
const DRAG_THRESHOLD_PX = 4;

interface Drag {
  pointerId: number;
  startY: number;
  startHeight: number;
  moved: boolean;
}

interface BottomSheetProps {
  /** Altura mientras se arrastra, o `null`. La guarda `App` (ver allí). */
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
  children: ReactNode;
}

/**
 * Abrir la hoja es abrir el relato: en la vista general, además, se sale de
 * ella, igual que con la ficha.
 */
function setOpen(store: TripStore, open: boolean) {
  const state = store.getState();
  if (open) state.openStory();
  else if (state.isPanelOpen) state.togglePanel();
}

/**
 * Hoja inferior de móvil con el raíl y la parada. Se despliega tocando el asa o
 * arrastrándola: mientras dura el arrastre la altura sigue al dedo y al soltar
 * encaja recogida o a media altura, que es lo único que va al store. Sin
 * transición: la hoja cambia de altura de golpe. La altura sale siempre de
 * `--sheet-h`, igual que la posición de la atribución.
 *
 * En escritorio es `display: contents`: el raíl y la tarjeta se colocan solos y
 * el asa no se ve. No lleva rol propio: los landmarks son sus hijos.
 */
export function BottomSheet({ dragHeight, onDragHeight, children }: BottomSheetProps) {
  const tripStore = useTripStoreApi();
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const showHint = useTripStore((state) => !state.isPanelOpen && !state.seenHints.includes('swipe'));
  const drag = useRef<Drag | null>(null);
  // El `click` que sigue al `pointerup` de un arrastre con ratón no debe
  // alternar. Con el dedo ese `click` no llega, así que se olvida en el
  // siguiente `pointerdown`.
  const swallowClick = useRef(false);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    swallowClick.current = false;
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: sheetHeight(viewerHeight(), isPanelOpen),
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dy) < DRAG_THRESHOLD_PX) return;
    current.moved = true;
    const max = sheetHalfHeight(viewerHeight());
    onDragHeight(Math.min(max, Math.max(SHEET_COLLAPSED_HEIGHT, current.startHeight - dy)));
  };

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!current.moved) return;

    swallowClick.current = true;
    const height = current.startHeight - (event.clientY - current.startY);
    onDragHeight(null);
    setOpen(tripStore, snapSheetOpen(height, viewerHeight()));
  };

  // El sistema se ha quedado el gesto (un scroll, una llamada): la hoja vuelve
  // a donde estaba.
  const onPointerCancel = () => {
    drag.current = null;
    onDragHeight(null);
  };

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    // `detail` 0 es un click de teclado (Intro, espacio): siempre alterna.
    if (swallowClick.current && event.detail !== 0) {
      swallowClick.current = false;
      return;
    }
    swallowClick.current = false;
    setOpen(tripStore, !tripStore.getState().isPanelOpen);
  };

  // En cuanto el arrastre pasa de la altura recogida se enseña el cuerpo, para
  // que la hoja no suba vacía (lo mira `StopPanel` con `group-data`).
  const isExpanding = dragHeight !== null && dragHeight > SHEET_COLLAPSED_HEIGHT;

  return (
    <div
      data-expanding={isExpanding ? '' : undefined}
      // Por encima de los controles de MapLibre (z-index 2): la atribución nunca
      // pinta sobre la hoja.
      className="group/sheet absolute inset-x-0 bottom-0 z-[3] flex h-[var(--sheet-h)] flex-col rounded-t-[12px] border-t border-white/10 bg-plate md:contents"
    >
      <button
        type="button"
        aria-expanded={isPanelOpen}
        aria-controls={STOP_PANEL_CONTENT_ID}
        aria-label={isPanelOpen ? 'Recoger el relato' : 'Desplegar el relato'}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        // El asa se ve de 18 px, pero se toca en 24: el `before` sube hasta el
        // hueco que queda bajo la atribución (WCAG 2.5.8).
        className="relative flex h-[var(--grabber-h)] shrink-0 cursor-grab touch-none items-center justify-center before:absolute before:inset-x-0 before:-top-1.5 before:bottom-0 before:content-[''] md:hidden"
      >
        {/* Hasta que se despliega por primera vez, el asa dice qué hace. */}
        {showHint ? (
          <span className="flex items-center gap-1.5 text-[11px] leading-none text-secondary-strong">
            <svg
              width={10}
              height={10}
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d="M3 10l5-5 5 5" />
            </svg>
            Desliza hacia arriba para leer el relato
          </span>
        ) : (
          <span className="h-1 w-9 rounded-sm bg-white/[0.28]" />
        )}
      </button>
      {children}
    </div>
  );
}
