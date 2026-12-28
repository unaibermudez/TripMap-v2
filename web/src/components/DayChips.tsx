import { useEffect, useMemo, useRef } from 'react';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { dayGroups } from '@/lib/days';

const CHIP = 'flex h-11 shrink-0 cursor-pointer items-center';
const PILL =
  'flex h-9 items-center rounded-full border border-line bg-plate px-3.5 text-[15px] font-semibold whitespace-nowrap text-title group-aria-pressed:border-title group-aria-pressed:bg-title group-aria-pressed:text-basalt';

/** Los días con paradas, en una fila que se desliza; el activo se trae a la vista. */
export function DayChips({ className }: { className: string }) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const active = useTripStore((state) => (state.isOverview ? null : (state.trip.stops[state.currentStopIndex]?.dayStart ?? null)));
  const groups = useMemo(() => dayGroups(trip), [trip]);
  const scroller = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = scroller.current;
    const chip = element?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!element || !chip) return;
    element.scrollTo({
      left: chip.offsetLeft - (element.clientWidth - chip.offsetWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [active]);

  // Con un solo día la fila no lleva a ningún sitio que no esté ya en el mapa.
  if (groups.length < 2) return null;

  return (
    <nav
      ref={scroller}
      aria-label="Días del viaje"
      className={`relative flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${className}`}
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
}
