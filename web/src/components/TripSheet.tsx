import { useMemo } from 'react';
import { Link } from 'react-router';
import { GRABBER, GRABBER_BAR, SHEET } from '@/components/BottomSheet';
import { DayList } from '@/components/DayList';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { useSheetDrag } from '@/components/useSheetDrag';
import { readableTextOn } from '@/lib/color';
import { tripDateRange } from '@/lib/dates';
import { dayGroups, tripSummary } from '@/lib/days';
import {
  isCompactRow,
  sheetFullHeight,
  sheetHalfHeight,
  TRIP_PEEK_HEIGHT,
  tripCompactHeight,
  viewerHeight,
  type TripSheetSize,
} from '@/lib/layout';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';

export const TRIP_TITLE_ID = 'trip-sheet-title';
const CONTENT_ID = 'trip-sheet-content';
const SECONDARY_ACTION =
  'flex h-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised-2 px-5 text-base font-semibold text-title no-underline max-[340px]:px-3';

interface TripSheetProps {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  /** La altura mientras se arrastra, o `null`. */
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
}

/**
 * La portada y la vista general en móvil: una hoja recogida, a media altura o
 * completa con qué viaje es, por dónde seguir y sus paradas por día. En una
 * ventana baja abre compacta (título, resumen y acciones) y el asa la despliega.
 */
export function TripSheet({ editHref, onDuplicate, dragHeight, onDragHeight }: TripSheetProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const isIntro = useTripStore((state) => state.isIntro);
  const stored = useTripStore((state) => state.tripSheet);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const viewport = useViewportHeight();
  const width = useViewportWidth();
  const groups = useMemo(() => dayGroups(trip), [trip]);

  // Sin sitio para la media, la recogida y la media son la compacta.
  const compactHeight = tripCompactHeight({ width, height: viewport });
  const size: TripSheetSize = compactHeight !== undefined && stored !== 'full' ? 'half' : stored;
  const isFull = size === 'full';
  const isPeek = size === 'peek' && dragHeight === null;
  // Mientras se arrastra ya se ve lo que se va a desplegar.
  const isCompact = compactHeight !== undefined && !isFull && dragHeight === null;
  const inRow = isCompact && isCompactRow({ width, height: viewport });
  const color = isIntro ? (trip.chapters[0]?.color ?? chapter.color) : chapter.color;
  const chapters = trip.chapters.length;

  const dragHandlers = useSheetDrag({
    height: () => {
      if (isFull) return sheetFullHeight(viewerHeight());
      if (compactHeight !== undefined) return compactHeight;
      return size === 'peek' ? TRIP_PEEK_HEIGHT : sheetHalfHeight(viewerHeight());
    },
    closedHeight: compactHeight ?? TRIP_PEEK_HEIGHT,
    onDragHeight,
    onSnap: (next) => {
      const closed: TripSheetSize = compactHeight === undefined ? 'peek' : 'half';
      tripStore.getState().setTripSheet(next === 'closed' ? closed : next);
    },
  });

  const toggle = () => {
    let next: TripSheetSize;
    if (isFull) next = 'half';
    else next = size === 'peek' ? 'half' : 'full';
    tripStore.getState().setTripSheet(next);
  };

  const resume = () => {
    const state = tripStore.getState();
    if (state.isIntro) state.startTrip();
    else state.exitOverview();
  };

  const actions = (
    <div
      // En la fila van por delante de la zona de toque del asa, que baja sobre ellas.
      className={`flex gap-2.5 ${inRow ? 'relative min-w-0 shrink-0 pr-4' : `px-4 pt-1 ${isCompact ? '' : 'flex-wrap'}`}`}
    >
      <button
        type="button"
        onClick={resume}
        className={`flex h-12 min-w-0 cursor-pointer items-center justify-center rounded-full px-6 text-base font-semibold max-[340px]:px-3 ${inRow ? 'max-w-[240px]' : ''}`}
        style={{ backgroundColor: color, color: readableTextOn(color) }}
      >
        <span className="truncate">{isIntro ? 'Empezar el viaje' : `Seguir en ${stop.name}`}</span>
      </button>
      {onDuplicate !== undefined && (
        <button type="button" onClick={onDuplicate} className={SECONDARY_ACTION}>
          Duplicar
        </button>
      )}
      {editHref !== undefined && (
        <Link to={editHref} className={SECONDARY_ACTION}>
          Editar
        </Link>
      )}
    </div>
  );

  return (
    <section aria-labelledby={TRIP_TITLE_ID} className={SHEET}>
      <div {...dragHandlers} className="shrink-0 cursor-grab touch-none select-none">
        <button
          type="button"
          aria-expanded={isFull}
          aria-controls={CONTENT_ID}
          aria-label={isFull ? 'Reducir la ficha del viaje' : 'Ampliar la ficha del viaje'}
          onClick={toggle}
          className={GRABBER}
        >
          <span className={GRABBER_BAR} />
        </button>
        <div className={inRow ? 'flex items-center gap-3' : ''}>
          <div className={`min-w-0 px-4 ${inRow ? 'flex-1' : 'pb-2'}`}>
            <h1
              id={TRIP_TITLE_ID}
              tabIndex={-1}
              className={`font-serif text-[28px] leading-[1.15] font-medium text-title ${isPeek || isCompact ? 'truncate' : 'line-clamp-2'}`}
            >
              {trip.title}
            </h1>
            <p className="truncate text-[15px] leading-5 text-secondary">{tripSummary(trip)}</p>
          </div>
          {inRow && actions}
        </div>
      </div>

      <div
        id={CONTENT_ID}
        className={`thin-scroll min-h-0 flex-1 ${isCompact ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain pb-4'} ${isPeek ? 'invisible' : ''}`}
      >
        {!inRow && actions}
        {/* Compacta, lo demás no cabe: no se pinta a medias. */}
        {!isCompact && (
          <>
            {trip.summary !== undefined && <p className="px-4 pt-4 text-base leading-[1.5] wrap-anywhere text-ui">{trip.summary}</p>}
            <p className="px-4 pt-3 text-[13px] leading-[18px] text-secondary">
              {tripDateRange(trip)} · {chapters === 1 ? '1 capítulo' : `${chapters} capítulos`}
            </p>
            <DayList groups={groups} onPick={(index) => tripStore.getState().pickStop(index)} />
          </>
        )}
      </div>
    </section>
  );
}
