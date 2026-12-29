import { useMemo } from 'react';
import { Link } from 'react-router';
import { DayList } from '@/components/DayList';
import { ShareTripButton } from '@/components/Share';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { readableTextOn } from '@/lib/color';
import { tripDateRange } from '@/lib/dates';
import { dayGroups, tripSummary } from '@/lib/days';
import { selectCurrentChapter, selectCurrentStop, selectSavedStopIndex } from '@/lib/store';

/*
 * La vista general del viaje, en tres piezas para que cada contenedor decida qué
 * queda fijo y qué se desplaza.
 */

export const TRIP_TITLE_ID = 'trip-title';
const SECONDARY_LOOK =
  'flex h-12 cursor-pointer items-center justify-center rounded-full bg-raised-2 px-5 text-base font-semibold text-title no-underline max-[380px]:px-4 max-[340px]:px-2.5 max-[340px]:text-[15px]';
const SECONDARY_ACTION = `${SECONDARY_LOOK} shrink-0`;

/** Qué hace la acción que no es recorrer el viaje. */
export function TripActionsNote({ origin }: { origin: TripOrigin }) {
  if (origin === undefined) return null;
  return (
    <p className="px-4 pt-2.5 text-[13px] leading-[18px] text-secondary">
      {origin === 'template'
        ? 'Te quedas una copia con tus fechas, para cambiar lo que quieras.'
        : 'Cambia paradas, fechas y textos en Editar. El itinerario original no cambia.'}
    </p>
  );
}

/** De dónde sale el viaje: un itinerario que se puede copiar, o la copia que se acaba de crear. */
export type TripOrigin = 'template' | 'copy' | undefined;

/** El título y el resumen. */
export function TripHeading({
  titleClassName,
  brief = false,
  origin,
}: {
  titleClassName: string;
  /** En una hoja sin sitio: el resumen, en una sola línea. */
  brief?: boolean;
  origin?: TripOrigin;
}) {
  const trip = useTripStore((state) => state.trip);
  const distances = useTripStore((state) => state.distances);

  return (
    <>
      <h1
        id={TRIP_TITLE_ID}
        tabIndex={-1}
        className={`font-serif text-[28px] leading-[1.15] font-medium text-title ${titleClassName}`}
      >
        {trip.title}
      </h1>
      <p className={`text-[15px] leading-5 text-secondary ${brief ? 'truncate' : 'line-clamp-2'}`}>
        {origin === 'copy' ? (
          <>
            <span className="font-semibold text-ok">Tu copia</span> · {tripDateRange(trip)} · solo la ves tú
          </>
        ) : (
          `${origin === 'template' ? 'Itinerario · ' : ''}${tripSummary(trip, distances, brief)}`
        )}
      </p>
    </>
  );
}

interface TripActionsProps {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  resumeClassName: string;
  /** En una hoja sin sitio: con «Seguir en…» delante, lo demás espera a que se despliegue. */
  compact?: boolean;
}

/** Empezar o seguir el viaje y, si se puede, duplicarlo o editarlo. */
export function TripActions({ editHref, onDuplicate, resumeClassName, compact = false }: TripActionsProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const isIntro = useTripStore((state) => state.isIntro);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const savedIndex = useTripStore(selectSavedStopIndex);
  const saved = savedIndex === null ? undefined : trip.stops[savedIndex];
  const showSecondary = !(compact && saved !== undefined);
  const color = isIntro ? (trip.chapters[0]?.color ?? chapter.color) : chapter.color;

  const resume = () => {
    const state = tripStore.getState();
    if (state.isIntro) state.startTrip();
    else state.exitOverview();
  };

  return (
    <>
      <button
        type="button"
        onClick={resume}
        className={`flex h-12 min-w-0 cursor-pointer items-center justify-center rounded-full px-6 text-base font-semibold max-[380px]:px-4 max-[340px]:px-2.5 max-[340px]:text-[15px] ${resumeClassName}`}
        style={{ backgroundColor: color, color: readableTextOn(color) }}
      >
        <span className="truncate">{isIntro ? 'Empezar el viaje' : `Seguir en ${stop.name}`}</span>
      </button>
      {savedIndex !== null && saved !== undefined && (
        <button
          type="button"
          onClick={() => tripStore.getState().pickStop(savedIndex)}
          className={`${SECONDARY_LOOK} max-w-full min-w-0`}
        >
          <span className="truncate">Seguir en {saved.name}</span>
        </button>
      )}
      {showSecondary && onDuplicate !== undefined && (
        <button type="button" onClick={onDuplicate} className={SECONDARY_ACTION}>
          Copiar y editar
        </button>
      )}
      {showSecondary && editHref !== undefined && (
        <Link to={editHref} className={SECONDARY_ACTION}>
          Editar
        </Link>
      )}
      {/* En una hoja sin sitio no cabe junto a otra acción: está al desplegarla. */}
      {(!compact || (saved === undefined && onDuplicate === undefined && editHref === undefined)) && (
        <ShareTripButton compact={compact} />
      )}
    </>
  );
}

/** La descripción, las fechas, los capítulos y las paradas por día. */
export function TripDetails({ currentIndex }: { currentIndex?: number | undefined }) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const distances = useTripStore((state) => state.distances);
  const groups = useMemo(() => dayGroups(trip, distances), [trip, distances]);
  const chapters = trip.chapters.length;

  return (
    <>
      {trip.summary !== undefined && <p className="px-4 pt-4 text-base leading-[1.5] wrap-anywhere text-ui">{trip.summary}</p>}
      <p className="px-4 pt-3 text-[13px] leading-[18px] text-secondary">
        {tripDateRange(trip)} · {chapters === 1 ? '1 capítulo' : `${chapters} capítulos`}
      </p>
      <DayList groups={groups} currentIndex={currentIndex} onPick={(index) => tripStore.getState().pickStop(index)} />
    </>
  );
}
