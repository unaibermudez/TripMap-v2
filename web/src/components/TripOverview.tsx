import { useMemo } from 'react';
import { isUndivided } from '@/lib/defaultChapter';
import type { Author } from '@/lib/author';
import { Link } from 'react-router';
import { AuthorName } from '@/components/AuthorName';
import { DayList } from '@/components/DayList';
import { ShareTripButton, useCanShare } from '@/components/Share';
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
const NOTE_ID = 'trip-actions-note';
const SECONDARY_ACTION =
  'flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-line px-4 text-[15px] font-semibold text-title no-underline -outline-offset-2 hover:bg-white/5 max-[340px]:px-3 max-[340px]:text-sm';

/** De dónde sale el viaje: una idea de TripMap o un viaje que se pueden copiar, o la copia que se acaba de crear. */
export type TripOrigin = 'idea' | 'trip' | 'copy' | undefined;

const NOTES: Record<NonNullable<TripOrigin>, string> = {
  idea: 'Te quedas una copia con tus fechas, para cambiar lo que quieras.',
  trip: 'Te quedas una copia de la ruta con tus fechas. Las fotos y el relato se quedan en el original.',
  copy: 'Cambia paradas, fechas y textos en Editar. El original no cambia.',
};

/** El título, quién lo firma y el resumen. */
export function TripHeading({
  titleClassName,
  brief = false,
  origin,
  author,
}: {
  titleClassName: string;
  /** En una hoja sin sitio: el resumen, en una sola línea, con el autor delante. */
  brief?: boolean;
  origin?: TripOrigin;
  author?: Author | undefined;
}) {
  const trip = useTripStore((state) => state.trip);
  const distances = useTripStore((state) => state.distances);
  const summary =
    origin === 'idea' ? (
      <>
        <span className="font-semibold text-warn">Idea de viaje</span> · {tripSummary(trip, distances, brief)}
      </>
    ) : origin === 'copy' ? (
      <>
        <span className="font-semibold text-ok">Tu copia</span> · {tripDateRange(trip)} · solo la ves tú
      </>
    ) : (
      tripSummary(trip, distances, brief)
    );

  return (
    <>
      <h1
        id={TRIP_TITLE_ID}
        tabIndex={-1}
        className={`font-serif text-[28px] leading-[1.15] font-medium wrap-anywhere text-title ${titleClassName}`}
      >
        {trip.title}
      </h1>
      {author !== undefined && !brief && <AuthorName author={author} className="-my-1" />}
      {origin === 'idea' && !brief && <p className="text-[13px] leading-[18px] text-secondary">Creada por TripMap con IA. No es el viaje de una persona.</p>}
      {author !== undefined && brief ? (
        <div className="flex min-w-0 text-[15px] leading-5 text-secondary">
          {/* 44 px de zona táctil hacia abajo, para no pisar el título: la línea ocupa 32 y los otros 12 caen en el hueco. */}
          {author.username === undefined ? (
            <span className="max-w-1/2 shrink-0 truncate">{author.name}</span>
          ) : (
            <Link to={`/u/${author.username}`} className="relative -mb-3 flex h-11 max-w-1/2 min-w-11 shrink-0 items-start hover:underline">
              <span className="truncate">{author.name}</span>
            </Link>
          )}
          <p className="min-w-0 truncate whitespace-pre"> · {summary}</p>
        </div>
      ) : (
        <p className={`text-[15px] leading-5 text-secondary ${brief ? 'truncate' : 'line-clamp-2'}`}>{summary}</p>
      )}
    </>
  );
}

interface TripActionsProps {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  /** En apaisado y sin alto: las dos filas, una al lado de la otra. */
  inline?: boolean;
}

/**
 * Seguir donde se dejó o, si no hay dónde, empezar el viaje; debajo, en una sola
 * fila que se desplaza, lo demás.
 */
export function TripActions({ editHref, onDuplicate, inline = false }: TripActionsProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const isIntro = useTripStore((state) => state.isIntro);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const savedIndex = useTripStore(selectSavedStopIndex);
  const canShare = useCanShare();
  const saved = savedIndex === null ? undefined : trip.stops[savedIndex];
  const shown = saved ?? (isIntro ? undefined : stop);
  const color =
    saved !== undefined
      ? (trip.chapters.find((candidate) => candidate.id === saved.chapterId)?.color ?? chapter.color)
      : isIntro
        ? (trip.chapters[0]?.color ?? chapter.color)
        : chapter.color;

  const hasRow = saved !== undefined || onDuplicate !== undefined || editHref !== undefined || canShare;
  // En apaisado, con fila, el principal le deja su ancho mínimo; solo, ese hueco no se descuenta.
  const inlineWidth = hasRow ? 'max-w-[min(240px,100%-184px)]' : 'max-w-[240px]';

  const start = () => {
    const state = tripStore.getState();
    if (state.isIntro) state.startTrip();
    else state.exitOverview();
  };

  return (
    <div className={inline ? 'relative flex max-w-[65%] min-w-0 shrink-0 items-center gap-2 pr-4' : 'flex flex-col gap-2'}>
      <button
        type="button"
        onClick={savedIndex === null ? start : () => tripStore.getState().pickStop(savedIndex)}
        className={`flex h-12 min-w-0 cursor-pointer items-center justify-center rounded-full text-base font-semibold ${inline ? `${inlineWidth} shrink-0 px-3` : 'mx-4 px-6 max-[340px]:px-4'}`}
        style={{ backgroundColor: color, color: readableTextOn(color) }}
      >
        <span className="truncate">{shown === undefined ? 'Empezar el viaje' : `Seguir en ${shown.name}`}</span>
      </button>
      {hasRow && (
        <div
          data-trip-actions
          // En la cabecera de la hoja, deslizar la fila no la arrastra.
          onPointerMove={(event) => event.stopPropagation()}
          // Chrome no acerca un botón que ya asoma: con el teclado se trae entero.
          onFocus={(event) => {
            if (event.target.matches(':focus-visible')) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }}
          className={`flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${inline ? 'min-w-44' : 'scroll-px-4 px-4 md:flex-wrap'}`}
        >
          {saved !== undefined && (
            <button type="button" onClick={start} className={SECONDARY_ACTION}>
              Empezar el viaje
            </button>
          )}
          {onDuplicate !== undefined && (
            <button type="button" onClick={onDuplicate} aria-describedby={NOTE_ID} className={SECONDARY_ACTION}>
              Copiar y editar
            </button>
          )}
          {editHref !== undefined && (
            <Link to={editHref} aria-describedby={NOTE_ID} className={SECONDARY_ACTION}>
              Editar
            </Link>
          )}
          <ShareTripButton className={SECONDARY_ACTION} />
        </div>
      )}
    </div>
  );
}

/** La descripción, las fechas, los capítulos, qué pasa al copiar y las paradas por día. */
export function TripDetails({ currentIndex, origin }: { currentIndex?: number | undefined; origin?: TripOrigin }) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const distances = useTripStore((state) => state.distances);
  const groups = useMemo(() => dayGroups(trip, distances), [trip, distances]);
  const chapters = trip.chapters.length;

  return (
    <>
      {trip.summary !== undefined && <p className="px-4 pt-4 text-base leading-[1.5] wrap-anywhere text-ui">{trip.summary}</p>}
      <p className="px-4 pt-3 text-[13px] leading-[18px] text-secondary">
        {tripDateRange(trip)}
        {isUndivided(trip.chapters) ? null : ` · ${chapters === 1 ? '1 capítulo' : `${chapters} capítulos`}`}
      </p>
      {origin !== undefined && (
        <p id={NOTE_ID} className="px-4 pt-2 text-[13px] leading-[18px] text-secondary">
          {NOTES[origin]}
        </p>
      )}
      <DayList groups={groups} currentIndex={currentIndex} onPick={(index) => tripStore.getState().pickStop(index)} />
    </>
  );
}
