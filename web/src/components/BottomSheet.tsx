import { useRef, type MouseEvent, type PointerEvent } from 'react';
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
import { sheetFullHeight, sheetHalfHeight, snapSheet, viewerHeight, type SheetSize } from '@/lib/layout';
import { arrivalSummary, sheetEyebrow } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop, type TripStore } from '@/lib/store';

/** Lo que tiene que moverse el dedo para que un toque cuente como arrastre. */
const DRAG_THRESHOLD_PX = 4;

/** La tarjeta activa del carrusel: donde vuelve el foco al cerrar la hoja. */
export const ACTIVE_CARD_ID = 'active-stop-card';

interface Drag {
  pointerId: number;
  startY: number;
  startHeight: number;
  moved: boolean;
}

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
  const drag = useRef<Drag | null>(null);
  // El `click` que sigue al `pointerup` de un arrastre con ratón no debe hacer
  // nada. Con el dedo ese `click` no llega, así que se olvida en el siguiente
  // `pointerdown`.
  const swallowClick = useRef(false);
  const arrival = arrivalSummary(index, stop.arrivalMode, distances[stop.id]);

  const heightAt = (current: Drag, clientY: number): number =>
    Math.min(sheetFullHeight(viewerHeight()), Math.max(0, current.startHeight - (clientY - current.startY)));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (!event.isPrimary || event.button !== 0) return;
    const height = viewerHeight();
    // Captura en lo que se ha tocado: el asa está en el borde de la hoja y el
    // primer movimiento ya se sale de ella, y el `click` de un botón sigue
    // llegando al botón.
    (event.target as Element).setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: isFull ? sheetFullHeight(height) : sheetHalfHeight(height),
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    if (!current.moved) {
      if (Math.abs(event.clientY - current.startY) < DRAG_THRESHOLD_PX) return;
      current.moved = true;
    }
    onDragHeight(heightAt(current, event.clientY));
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!current.moved) return;

    swallowClick.current = true;
    onDragHeight(null);
    setSize(tripStore, snapSheet(heightAt(current, event.clientY), viewerHeight()));
  };

  // El sistema se ha quedado el gesto (una llamada): la hoja vuelve a donde
  // estaba.
  const onPointerCancel = () => {
    drag.current = null;
    onDragHeight(null);
  };

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    // `detail` 0 es un click de teclado (Intro, espacio): siempre vale.
    if (swallowClick.current && event.detail !== 0) event.stopPropagation();
    swallowClick.current = false;
  };

  const close = () => {
    tripStore.getState().togglePanel();
    requestAnimationFrame(() => document.getElementById(ACTIVE_CARD_ID)?.focus({ preventScroll: true }));
  };

  return (
    <aside
      aria-label="Detalle de la parada"
      // Por encima de los controles de MapLibre (z-index 2): la atribución nunca
      // pinta sobre la hoja.
      className="absolute inset-x-0 bottom-0 z-[3] flex h-[var(--sheet-h)] flex-col overflow-hidden rounded-t-[22px] border-t border-line bg-plate"
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={onClickCapture}
        className="shrink-0 cursor-grab touch-none select-none"
      >
        <button
          type="button"
          aria-expanded={isFull}
          aria-controls={STOP_PANEL_CONTENT_ID}
          aria-label={isFull ? 'Reducir el relato' : 'Ampliar el relato'}
          onClick={() => tripStore.getState().setSheetFull(!isFull)}
          // Se ve de 26 px y se toca en 44: el `after` baja sobre la cabecera.
          className="relative flex h-[26px] w-full cursor-grab items-center justify-center after:absolute after:inset-x-16 after:top-0 after:h-11 after:content-['']"
        >
          <span className="h-1 w-10 rounded-sm bg-white/[0.28]" />
        </button>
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
        <div className="px-4 pt-4 pb-6">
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
