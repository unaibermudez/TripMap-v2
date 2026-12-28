import { ChapterStart } from '@/components/ChapterStart';
import { Markdown } from '@/components/Markdown';
import { STOP_TITLE_ID } from '@/components/StopMeta';
import { StopHero } from '@/components/StopHero';
import { Arrow } from '@/components/StopNav';
import { STOP_PANEL_CONTENT_ID } from '@/components/StopPanel';
import { TripEnd } from '@/components/TripEnd';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useStopSteps } from '@/components/useStopSteps';
import { readableTextOn } from '@/lib/color';
import { useViewportHeight } from '@/components/useIsMobile';
import { useSheetDrag } from '@/components/useSheetDrag';
import { CARDS_HEIGHT, hasHalfSheet, sheetFullHeight, sheetHalfHeight, viewerHeight, type SheetSize } from '@/lib/layout';
import { arrivalSummary, sheetEyebrow } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop, type TripStore } from '@/lib/store';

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
  const chapter = useTripStore(selectCurrentChapter);
  const index = useTripStore((state) => state.currentStopIndex);
  const total = useTripStore((state) => state.trip.stops.length);
  const isFull = useTripStore((state) => state.isSheetFull);
  const { back, next, showWholeTrip } = useStopSteps();
  const arrival = arrivalSummary(index, stop.arrivalMode, distances[stop.id]);

  const viewport = useViewportHeight();
  const hasHalf = hasHalfSheet(viewport);
  const dragHandlers = useSheetDrag({
    height: () => (isFull ? sheetFullHeight(viewerHeight()) : sheetHalfHeight(viewerHeight())),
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
      aria-label="Detalle de la parada"
      // Por encima de los controles de MapLibre (z-index 2): la atribución nunca
      // pinta sobre la hoja.
      className={SHEET}
    >
      <div {...dragHandlers} className="shrink-0 cursor-grab touch-none select-none">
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
            <p className="mt-0.5 text-[15px] leading-5 text-secondary">{sheetEyebrow(stop, index, total)}</p>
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
      <div key={stop.id} id={STOP_PANEL_CONTENT_ID} className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ChapterStart />
        <StopHero />
        <div className="px-4 pt-4 pb-6 wrap-anywhere">
          <h2 id={STOP_TITLE_ID} tabIndex={-1} className="text-[19px] leading-[25px] font-semibold text-title outline-none">
            {stop.title}
          </h2>
          <div className="mt-2.5">
            <Markdown body={stop.body} />
          </div>
          <TripEnd />
        </div>
      </div>

      <div className="flex shrink-0 gap-2.5 border-t border-hairline px-4 pt-2.5 pb-3.5">
        {back !== null && (
          <button
            type="button"
            aria-label={back.label}
            onClick={back.run}
            className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised-2 text-title"
          >
            <Arrow direction="prev" size={22} />
          </button>
        )}
        <button
          type="button"
          {...(next === null ? {} : { 'aria-label': `Siguiente parada: ${next.name}` })}
          onClick={next === null ? showWholeTrip : next.run}
          className="flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full pr-[18px] pl-5 text-left text-base font-semibold"
          style={{ backgroundColor: chapter.color, color: readableTextOn(chapter.color) }}
        >
          <span className="min-w-0 flex-1 truncate">{next === null ? 'Ver el viaje entero' : next.name}</span>
          <Arrow direction="next" size={22} />
        </button>
      </div>
    </aside>
  );
}
