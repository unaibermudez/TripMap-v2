import { useTripStore } from '@/components/TripStoreProvider';
import { fromPrevious, stopPosition, writtenStopDate } from '@/lib/panelText';
import { selectCurrentStop } from '@/lib/store';

/**
 * Lo que va bajo el nombre de la parada, en el panel y en la hoja: la fecha
 * escrita, el día con su posición y de dónde se viene, que puede ocupar dos líneas.
 */
export function StopLines({ distances }: { distances: Readonly<Record<string, number>> }) {
  const stop = useTripStore(selectCurrentStop);
  const index = useTripStore((state) => state.currentStopIndex);
  const stops = useTripStore((state) => state.trip.stops);
  const startDate = useTripStore((state) => state.trip.startDate);
  const date = writtenStopDate(startDate, stop);
  const from = fromPrevious(stops[index - 1], stop.arrivalMode, distances[stop.id]);

  // En móvil apaisado, seguidas: apiladas dejarían el relato sin sitio.
  return (
    <div className="mt-0.5 text-[15px] leading-5 text-secondary wrap-anywhere max-md:[@media(max-height:479px)]:flex max-md:[@media(max-height:479px)]:flex-wrap max-md:[@media(max-height:479px)]:items-baseline max-md:[@media(max-height:479px)]:gap-x-3">
      {date !== undefined && <p className="font-serif text-base leading-[22px] font-medium text-ui">{date}</p>}
      <p>{stopPosition(stop, index, stops.length)}</p>
      {from !== '' && <p>{from}</p>}
    </div>
  );
}
