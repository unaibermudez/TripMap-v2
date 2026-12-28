import { TravelModeIcon } from '@/components/TravelModeIcon';
import { formatDays } from '@/lib/dates';
import { formatCoords } from '@/lib/format';
import { chapterEyebrow, stopCounter } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';
import { arrivalLabel } from '@/lib/travel';
import { useTripStore } from '@/components/TripStoreProvider';

/** El título de la parada en la tarjeta y en la hoja desplegada. */
export const STOP_TITLE_ID = 'stop-title';

/**
 * Qué parada es, en la tarjeta de escritorio: una línea en mono con el color del
 * capítulo, el título en serif y los datos (lugar, fecha, coordenadas y cómo se
 * llegó).
 */
export function StopMeta() {
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);

  const total = trip.stops.length;
  const arrivalMode = stop.arrivalMode;
  const chapterNumber = trip.chapters.findIndex((candidate) => candidate.id === chapter.id) + 1;

  return (
    <div>
      <p className="flex items-baseline justify-between gap-3 font-mono text-[11px] leading-[1.3] tracking-[0.12em] uppercase">
        <span className="min-w-0 truncate" style={{ color: chapter.color }}>
          {chapterEyebrow(chapterNumber, trip.chapters.length, chapter.title)}
        </span>
        <span className="shrink-0 text-muted tracking-normal normal-case">
          {stopCounter(currentStopIndex, total)}
        </span>
      </p>

      <h2
        // Donde se deja el foco al salir de la vista general con la ficha, que
        // desaparece al pulsarla. No es un control: sin anillo.
        id={STOP_TITLE_ID}
        tabIndex={-1}
        className="mt-2.5 font-serif text-[32px] leading-[1.1] font-medium text-balance text-title outline-none"
      >
        {stop.title}
      </h2>

      <p className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] leading-[1.2] text-secondary-strong">
        <span className="font-semibold">{stop.name}</span>
        <span className="font-mono text-xs text-secondary">
          {formatDays(trip.startDate, stop.dayStart, stop.dayEnd)}
        </span>
        <span className="font-mono text-xs text-muted">{formatCoords(stop.coords)}</span>
        {arrivalMode !== undefined && (
          <span className="flex items-center gap-1.5 text-secondary">
            <TravelModeIcon mode={arrivalMode} />
            {arrivalLabel(arrivalMode)}
          </span>
        )}
      </p>
    </div>
  );
}
