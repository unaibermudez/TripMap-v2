import { StopDetail, StopDetailFooter } from '@/components/StopDetail';
import { STOP_PANEL_CONTENT_ID } from '@/components/StopPanel';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { useSheetDrag } from '@/components/useSheetDrag';
import { CARDS_HEIGHT, hasHalfSheet, type SheetSize } from '@/lib/layout';
import { arrivalSummary, sheetEyebrow } from '@/lib/panelText';
import { selectCurrentStop, type TripStore } from '@/lib/store';

/** Las hojas de abajo en móvil: la de la parada y la del viaje. */
export const SHEET =
  'absolute inset-x-0 bottom-0 z-[3] flex h-[calc(var(--sheet-h)+var(--safe-b))] flex-col overflow-hidden rounded-t-[22px] border-t border-line bg-plate pr-[var(--safe-r)] pb-[var(--safe-b)] pl-[var(--safe-l)]';
/** Se ve de 26 px y se toca en 44: el `after` baja sobre la cabecera. */
export const GRABBER =
  "relative flex h-[26px] w-full cursor-grab items-center justify-center after:absolute after:inset-x-16 after:top-0 after:h-11 after:content-['']";
export const GRABBER_BAR = 'h-1 w-10 rounded-sm bg-white/[0.28]';

/** La tarjeta activa del carrusel: donde vuelve el foco al cerrar la hoja. */
export const ACTIVE_CARD_ID = 'active-stop-card';

function setSize(store: TripStore, size: SheetSize) {
  const state = store.getState();
  if (size === 'closed') {
    if (state.isPanelOpen) state.togglePanel();
    return;
  }
  state.setSheetFull(size === 'full');
}

interface BottomSheetProps {
  distances: Record<string, number>;
  /** Altura mientras se arrastra; la guarda `App`, que de ella saca `--sheet-h`. */
  onDragHeight: (height: number | null) => void;
}

/**
 * La parada en móvil: una hoja a media altura o completa con la foto, el relato
 * y, fija abajo, la navegación. Se arrastra por la cabecera: mientras dura, la
 * altura sigue al dedo y al soltar encaja en media, completa o recogida (las
 * tarjetas), que es lo único que va al store. La altura sale de `--sheet-h`.
 */
export function BottomSheet({ distances, onDragHeight }: BottomSheetProps) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const index = useTripStore((state) => state.currentStopIndex);
  const total = useTripStore((state) => state.trip.stops.length);
  const isFull = useTripStore((state) => state.isSheetFull);
  const startDate = useTripStore((state) => state.trip.startDate);
  const arrival = arrivalSummary(index, stop.arrivalMode, distances[stop.id]);

  const viewport = useViewportHeight();
  const hasHalf = hasHalfSheet(viewport);
  const { handlers, contentRef } = useSheetDrag({
    canExpand: hasHalf && !isFull,
    closedHeight: CARDS_HEIGHT,
    onDragHeight,
    onSnap: (size) => setSize(tripStore, size),
  });

  const close = () => {
    tripStore.getState().togglePanel();
    requestAnimationFrame(() => document.getElementById(ACTIVE_CARD_ID)?.focus({ preventScroll: true }));
  };

  return (
    <aside
      data-sheet
      aria-label="Detalle de la parada"
      // Por encima de los controles de MapLibre (z-index 2): la atribución nunca
      // pinta sobre la hoja.
      className={SHEET}
    >
      <div {...handlers} className="shrink-0 cursor-grab touch-none select-none">
        {/* Sin media altura no hay nada que ampliar: el asa solo se arrastra. */}
        {hasHalf ? (
          <button
            type="button"
            aria-expanded={isFull}
            aria-controls={STOP_PANEL_CONTENT_ID}
            aria-label={isFull ? 'Reducir el relato' : 'Ampliar el relato'}
            onClick={() => tripStore.getState().setSheetFull(!isFull)}
            className={GRABBER}
          >
            <span className={GRABBER_BAR} />
          </button>
        ) : (
          <div aria-hidden="true" className={GRABBER}>
            <span className={GRABBER_BAR} />
          </div>
        )}
        <div className="flex items-start gap-3 px-4 pb-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-[26px] leading-[1.2] font-medium text-title">{stop.name}</p>
            <p className="mt-0.5 text-[15px] leading-5 text-secondary">{sheetEyebrow(startDate, stop, index, total)}</p>
            {arrival !== '' && <p className="text-[15px] leading-5 text-secondary">{arrival}</p>}
          </div>
          <button
            type="button"
            aria-label="Cerrar el relato"
            onClick={close}
            className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised-2 text-title"
          >
            <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </div>

      {/* Con la parada como `key`, cada parada se lee desde arriba. */}
      <div ref={contentRef} key={stop.id} id={STOP_PANEL_CONTENT_ID} className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <StopDetail swipeable />
      </div>

      <StopDetailFooter />
    </aside>
  );
}
