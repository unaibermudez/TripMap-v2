import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { StopTicks } from '@/components/StopTicks';
import { formatDays } from '@/lib/dates';
import { selectCurrentStop } from '@/lib/store';
import {
  scrollLeftFor,
  stopCenterRatio,
  stopIndexAtRatio,
  type ChapterSegment,
} from '@/lib/timeline';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * Ancho mínimo de cada parada: lo justo para acertarle con el dedo. Con pocas
 * paradas la pista se estira para llenar el ancho; con muchas, se desplaza.
 */
const MIN_SLOT_PX = 28;

interface ChapterTrackProps {
  segment: ChapterSegment;
}

/**
 * El capítulo activo, abierto: su título y fechas, y una pista con sus paradas
 * que es a la vez el `slider` de la parada actual. La escala es uniforme por
 * índice (§2.8) dentro del capítulo, y el arrastre no sale de él: para cambiar
 * de capítulo están los capítulos colapsados, las flechas y los botones del
 * panel.
 */
export function ChapterTrack({ segment }: ChapterTrackProps) {
  const tripStore = useTripStoreApi();
  const { chapter, startIndex, stopCount } = segment;

  const startDate = useTripStore((state) => state.trip.startDate);
  const allStops = useTripStore((state) => state.trip.stops);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const currentStop = useTripStore(selectCurrentStop);

  const stops = useMemo(
    () => allStops.slice(startIndex, startIndex + stopCount),
    [allStops, startIndex, stopCount],
  );
  const localIndex = currentStopIndex - startIndex;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const track = trackRef.current;
    if (scroller === null || track === null) return;

    const slot = track.clientWidth / stopCount;
    const offset = stopCenterRatio(localIndex, stopCount) * track.clientWidth;
    const left = scrollLeftFor(offset, scroller.scrollLeft, scroller.clientWidth, slot * 2);
    if (left === null) return;

    // `isScrubbing` se lee del store en el momento de desplazar y no como
    // estado de React: durante el arrastre el desplazamiento suave llegaría
    // tarde y se pelearía con el puntero.
    scroller.scrollTo({ left, behavior: tripStore.getState().isScrubbing ? 'auto' : 'smooth' });
  }, [localIndex, stopCount]);

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const indexAtClientX = (clientX: number): number => {
    const track = trackRef.current;
    if (track === null) return currentStopIndex;

    const { left, width } = track.getBoundingClientRect();
    return startIndex + stopIndexAtRatio((clientX - left) / width, stopCount);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    // El orden importa: con `isScrubbing` ya puesto, la capa de URL trata este
    // primer salto como parte del arrastre y no ensucia el historial (§3.3).
    // Un click suelto acaba dejando una única entrada al levantar el dedo.
    tripStore.getState().startScrub();
    tripStore.getState().goToStop(indexAtClientX(event.clientX));
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      // Con el ratón por encima, sin arrastrar, la pista dice qué parada hay
      // debajo antes de pulsar.
      if (event.pointerType === 'mouse') setHoverIndex(indexAtClientX(event.clientX));
      return;
    }
    tripStore.getState().goToStop(indexAtClientX(event.clientX));
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    tripStore.getState().endScrub();
  };

  return (
    // En escritorio el capítulo abierto reserva sitio para todas sus paradas:
    // así encogen antes los capítulos colapsados y la pista no desborda.
    <div
      className="flex min-w-0 flex-1 items-stretch max-md:gap-3 max-md:pl-4 md:min-w-[max(24rem,calc(164px+26px+var(--track-px)))]"
      style={{ '--track-px': `${stopCount * MIN_SLOT_PX}px` } as CSSProperties}
    >
      <div className="flex max-w-36 shrink-0 flex-col justify-center gap-1 md:w-[164px] md:max-w-none md:px-[18px]">
        <span
          className="truncate text-xs font-semibold md:line-clamp-2 md:text-sm md:leading-[1.25] md:whitespace-normal"
          style={{ color: chapter.color }}
        >
          {chapter.title}
        </span>
        <span className="truncate font-mono text-[11px] text-muted max-md:hidden">
          {formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')}
        </span>
      </div>

      {/* El e2e mide aquí que la pista no desborde en vertical. */}
      <div
        ref={scrollerRef}
        data-testid="timeline-scroller"
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] md:mr-[22px] md:ml-1 [&::-webkit-scrollbar]:hidden"
      >
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Parada actual"
          aria-valuemin={startIndex}
          aria-valuemax={startIndex + stopCount - 1}
          aria-valuenow={currentStopIndex}
          aria-valuetext={currentStop.name}
          className="relative h-full min-w-full cursor-pointer touch-none select-none focus-visible:outline-offset-[-2px]"
          style={{ width: stopCount * MIN_SLOT_PX }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHoverIndex(null)}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <StopTicks
            stops={stops}
            localIndex={localIndex}
            currentName={currentStop.name}
            hoverLocalIndex={hoverIndex === null ? null : hoverIndex - startIndex}
            color={chapter.color}
          />
        </div>
      </div>
    </div>
  );
}
