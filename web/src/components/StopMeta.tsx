import { TravelModeIcon } from '@/components/TravelModeIcon';
import { formatDays } from '@/lib/dates';
import { formatCoords, formatIndex } from '@/lib/format';
import { chapterEyebrow, stopCounter, stopEyebrow } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';
import { arrivalLabel, travelModeHeading } from '@/lib/travel';
import { useTripStore } from '@/components/TripStoreProvider';

/** El título de la parada en la tarjeta y en la hoja desplegada. */
export const STOP_TITLE_ID = 'stop-title';

interface StopMetaProps {
  /**
   * Solo la línea de arriba y el título: la cabecera de la hoja de móvil
   * recogida. Sin él, también la línea de datos, como en la tarjeta y en la hoja
   * desplegada.
   */
  compact?: boolean;
}

/**
 * Qué parada es: una línea en mono con el color del capítulo, el título en serif
 * y los datos (lugar, fecha, coordenadas y cómo se llegó). En escritorio la
 * línea de arriba dice el capítulo y el número de parada; en móvil, el lugar y
 * el día, que allí no salen en la línea de datos.
 */
export function StopMeta({ compact = false }: StopMetaProps) {
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);

  const total = trip.stops.length;
  const arrivalMode = stop.arrivalMode;
  const chapterNumber = trip.chapters.findIndex((candidate) => candidate.id === chapter.id) + 1;

  return (
    <div className={compact ? 'flex flex-col gap-1.5 px-4 pt-3.5' : undefined}>
      <p className="flex items-baseline justify-between gap-3 font-mono text-[10px] leading-[1.3] tracking-[0.12em] uppercase md:text-[11px]">
        <span className="min-w-0 truncate" style={{ color: chapter.color }}>
          <span className="md:hidden">{stopEyebrow(trip.startDate, stop)}</span>
          <span className="max-md:hidden">
            {chapterEyebrow(chapterNumber, trip.chapters.length, chapter.title)}
          </span>
        </span>
        <span className="shrink-0 text-muted md:tracking-normal md:normal-case">
          <span className="md:hidden">{formatIndex(currentStopIndex, total)}</span>
          <span className="max-md:hidden">{stopCounter(currentStopIndex, total)}</span>
        </span>
      </p>

      <h2
        // Donde se deja el foco al salir de la vista general con la ficha, que
        // desaparece al pulsarla. No es un control: sin anillo.
        id={compact ? undefined : STOP_TITLE_ID}
        tabIndex={compact ? undefined : -1}
        className={`font-serif text-2xl leading-[1.12] font-medium text-title outline-none md:text-[32px] md:leading-[1.1] md:text-balance ${
          compact ? '' : 'mt-2 md:mt-2.5'
        }`}
      >
        {stop.title}
      </h2>

      {!compact && (
        <p className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs leading-[1.2] text-secondary md:mt-3 md:text-[13px] md:leading-[1.2] md:text-secondary-strong">
          <span className="font-semibold max-md:hidden">{stop.name}</span>
          <span className="font-mono text-xs text-secondary max-md:hidden">
            {formatDays(trip.startDate, stop.dayStart, stop.dayEnd)}
          </span>
          <span className="font-mono text-[11px] md:text-xs md:text-muted">
            {formatCoords(stop.coords)}
          </span>
          {arrivalMode !== undefined && (
            <span className="flex items-center gap-1.5 text-secondary">
              <TravelModeIcon mode={arrivalMode} />
              <span className="md:hidden">{travelModeHeading(arrivalMode)}</span>
              <span className="max-md:hidden">{arrivalLabel(arrivalMode)}</span>
            </span>
          )}
        </p>
      )}
    </div>
  );
}
