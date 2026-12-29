import { useEffect, useMemo, useRef, useState, type WheelEvent } from 'react';
import { Arrow } from '@/components/Arrow';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { dayGroups } from '@/lib/days';

const CHIP = 'flex h-11 shrink-0 cursor-pointer items-center';
const PILL =
  'flex h-9 items-center rounded-full border border-line bg-plate px-3.5 text-[15px] font-semibold whitespace-nowrap text-title group-aria-pressed:border-title group-aria-pressed:bg-title group-aria-pressed:text-basalt max-md:shadow-[0_2px_8px_rgb(0_0_0/0.5)] max-md:group-aria-pressed:border-basalt';

const ARROW =
  'pointer-events-auto flex size-9 shrink-0 cursor-pointer items-center justify-center self-center rounded-full border border-line bg-plate text-title aria-disabled:cursor-default aria-disabled:text-muted';

/** Con la rueda del ratón, que solo da vertical, la fila se desplaza en horizontal. */
function scrollWithWheel(event: WheelEvent<HTMLElement>): void {
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  // En modo líneas (Firefox) el delta no viene en píxeles.
  event.currentTarget.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 40 : 1);
}

interface DayChipsProps {
  className: string;
  /** Con ratón: flechas en los extremos cuando no caben, y la rueda desplaza. */
  arrows?: boolean;
}

/** Los días con paradas, en una fila que se desliza; el activo se trae a la vista. */
export function DayChips({ className, arrows = false }: DayChipsProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const active = useTripStore((state) => (state.isOverview ? null : (state.trip.stops[state.currentStopIndex]?.dayStart ?? null)));
  const groups = useMemo(() => dayGroups(trip), [trip]);
  const scroller = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: false });

  const measureEdges = () => {
    const element = scroller.current;
    if (element === null) return;
    const start = element.scrollLeft <= 1;
    const end = element.scrollLeft >= element.scrollWidth - element.clientWidth - 1;
    setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
  };

  // Se compara con el hueco entero, no con la fila: las flechas la estrechan.
  useEffect(() => {
    const outer = frame.current;
    if (!arrows || outer === null) return;
    const observer = new ResizeObserver(() => {
      const element = scroller.current;
      if (element !== null) setOverflows(element.scrollWidth > outer.clientWidth + 1);
      measureEdges();
    });
    observer.observe(outer);
    return () => observer.disconnect();
  }, [arrows, groups]);

  useEffect(() => {
    const element = scroller.current;
    const chip = element?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!element || !chip) return;
    element.scrollTo({
      left: chip.offsetLeft - (element.clientWidth - chip.offsetWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
    measureEdges();
  }, [active, overflows]);

  // Con un solo día la fila no lleva a ningún sitio que no esté ya en el mapa.
  if (groups.length < 2) return null;

  const nav = (
    <nav
      ref={scroller}
      aria-label="Días del viaje"
      onScroll={arrows ? measureEdges : undefined}
      onWheel={arrows ? scrollWithWheel : undefined}
      className={`relative flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${arrows ? 'pointer-events-auto min-w-0' : className}`}
    >
      <button type="button" aria-pressed={active === null} onClick={() => tripStore.getState().showOverview()} className={`group ${CHIP}`}>
        <span className={PILL}>Viaje</span>
      </button>
      {groups.map((group) => (
        <button
          key={group.day}
          type="button"
          aria-pressed={active === group.day}
          onClick={() => {
            const first = group.stops[0];
            if (first !== undefined) tripStore.getState().goToStop(first.index);
          }}
          className={`group ${CHIP}`}
        >
          <span className={PILL}>{group.label}</span>
        </button>
      ))}
    </nav>
  );
  if (!arrows) return nav;

  const step = (direction: 1 | -1) => {
    const element = scroller.current;
    element?.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: 'smooth' });
  };
  const arrow = (direction: 'prev' | 'next', atEdge: boolean) => (
    <button
      type="button"
      aria-label={direction === 'prev' ? 'Días anteriores' : 'Días siguientes'}
      // `aria-disabled` y no `disabled`: al llegar al extremo no pierde el foco.
      aria-disabled={atEdge}
      onClick={() => step(direction === 'prev' ? -1 : 1)}
      className={ARROW}
    >
      <Arrow direction={direction} />
    </button>
  );

  return (
    <div ref={frame} className={`flex gap-2 ${className}`}>
      {overflows && arrow('prev', edges.start)}
      {nav}
      {overflows && arrow('next', edges.end)}
    </div>
  );
}
