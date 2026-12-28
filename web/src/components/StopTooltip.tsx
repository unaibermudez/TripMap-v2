import { formatDays } from '@/lib/dates';
import { useTripStore } from '@/components/TripStoreProvider';

export interface StopHover {
  index: number;
  x: number;
  y: number;
}

/**
 * El nombre y la fecha de la parada que hay bajo el ratón, encima del
 * marcador: el mapa dice qué es cada punto antes de pulsarlo. La parada actual
 * ya lleva su nombre en el mapa y no lo repite, salvo en la vista general y la
 * portada, que solo pintan puntos.
 */
export function StopTooltip({ hover }: { hover: StopHover | null }) {
  const startDate = useTripStore((state) => state.trip.startDate);
  const stop = useTripStore((state) =>
    hover === null || (hover.index === state.currentStopIndex && !state.isOverview && !state.isIntro)
      ? undefined
      : state.trip.stops[hover.index],
  );
  if (hover === null || stop === undefined) return null;

  return (
    <div
      role="tooltip"
      className="map-plate pointer-events-none rounded-sm absolute z-[2] flex -translate-x-1/2 -translate-y-full flex-col gap-0.5 px-3 py-2 whitespace-nowrap"
      style={{ left: hover.x, top: hover.y - 14 }}
    >
      <span className="text-[13px] leading-[1.25] font-semibold text-title">{stop.name}</span>
      <span className="font-mono text-[11px] text-secondary">
        {formatDays(startDate, stop.dayStart, stop.dayEnd, 'short')}
      </span>
    </div>
  );
}
