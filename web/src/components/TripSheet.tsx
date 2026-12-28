import { useMemo } from 'react';
import { Link } from 'react-router';
import { GRABBER, GRABBER_BAR, SHEET } from '@/components/BottomSheet';
import { DayList } from '@/components/DayList';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { useSheetDrag } from '@/components/useSheetDrag';
import { readableTextOn } from '@/lib/color';
import { tripDateRange } from '@/lib/dates';
import { dayGroups, tripSummary } from '@/lib/days';
import {
  hasHalfSheet,
  sheetFullHeight,
  sheetHalfHeight,
  TRIP_PEEK_HEIGHT,
  viewerHeight,
  type TripSheetSize,
} from '@/lib/layout';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';

export const TRIP_TITLE_ID = 'trip-sheet-title';
const CONTENT_ID = 'trip-sheet-content';
const SECONDARY_ACTION =
  'flex h-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised-2 px-5 text-base font-semibold text-title no-underline';

interface TripSheetProps {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  /** La altura mientras se arrastra, o `null`. */
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
}

/**
 * La portada y la vista general en móvil: una hoja recogida, a media altura o
 * completa con qué viaje es, por dónde seguir y sus paradas por día.
 */
export function TripSheet({ editHref, onDuplicate, dragHeight, onDragHeight }: TripSheetProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const isIntro = useTripStore((state) => state.isIntro);
  const stored = useTripStore((state) => state.tripSheet);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const viewport = useViewportHeight();
  const groups = useMemo(() => dayGroups(trip), [trip]);

  const hasHalf = hasHalfSheet(viewport);
  const size: TripSheetSize = stored === 'half' && !hasHalf ? 'full' : stored;
  const isFull = size === 'full';
  const isPeek = size === 'peek' && dragHeight === null;
  const color = isIntro ? (trip.chapters[0]?.color ?? chapter.color) : chapter.color;
  const chapters = trip.chapters.length;

  const dragHandlers = useSheetDrag({
    height: () => {
      if (size === 'peek') return TRIP_PEEK_HEIGHT;
      return isFull ? sheetFullHeight(viewerHeight()) : sheetHalfHeight(viewerHeight());
    },
    closedHeight: TRIP_PEEK_HEIGHT,
    onDragHeight,
    onSnap: (next) => tripStore.getState().setTripSheet(next === 'closed' ? 'peek' : next),
  });

  const toggle = () => {
    const smaller = hasHalf ? 'half' : 'peek';
    const bigger = size === 'peek' && hasHalf ? 'half' : 'full';
    tripStore.getState().setTripSheet(isFull ? smaller : bigger);
  };

  const resume = () => {
    const state = tripStore.getState();
    if (state.isIntro) state.startTrip();
    else state.exitOverview();
  };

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
        <div className="px-4 pb-2">
          <h1
            id={TRIP_TITLE_ID}
            tabIndex={-1}
            className={`font-serif text-[28px] leading-[1.15] font-medium text-title ${isPeek ? 'truncate' : 'line-clamp-2'}`}
          >
            {trip.title}
          </h1>
          <p className="truncate text-[15px] leading-5 text-secondary">{tripSummary(trip)}</p>
        </div>
      </div>

      <div
        id={CONTENT_ID}
        className={`thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 ${isPeek ? 'invisible' : ''}`}
      >
        <div className="flex flex-wrap gap-2.5 px-4 pt-1">
          <button
            type="button"
            onClick={resume}
            className="flex h-12 min-w-0 cursor-pointer items-center justify-center rounded-full px-6 text-base font-semibold"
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
        {trip.summary !== undefined && <p className="px-4 pt-4 text-base leading-[1.5] text-ui">{trip.summary}</p>}
        <p className="px-4 pt-3 text-[13px] leading-[18px] text-secondary">
          {tripDateRange(trip)} · {chapters === 1 ? '1 capítulo' : `${chapters} capítulos`}
        </p>
        <DayList groups={groups} onPick={(index) => tripStore.getState().pickStop(index)} />
      </div>
    </section>
  );
}
