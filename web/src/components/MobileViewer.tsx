import { ACTIVE_CARD_ID, BottomSheet } from '@/components/BottomSheet';
import type { Author } from '@/lib/author';
import { STOP_TITLE_ID } from '@/components/StopDetail';
import { StopCarousel } from '@/components/StopCarousel';
import { TRIP_TITLE_ID, type TripOrigin } from '@/components/TripOverview';
import { TripSheet } from '@/components/TripSheet';
import { useTripStore } from '@/components/TripStoreProvider';
import { useKeepFocus } from '@/components/useKeepFocus';
import type { TripState } from '@/lib/store';

interface MobileViewerProps {
  distances: Record<string, number>;
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  origin?: TripOrigin;
  author?: Author | undefined;
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
}

type View = 'trip' | 'sheet' | 'cards';

const viewOf = (state: TripState): View => (state.isOverview ? 'trip' : state.isPanelOpen ? 'sheet' : 'cards');

/** Dónde queda el foco en cada vista si lo que lo tenía se ha ido. */
const FOCUS_TARGET: Record<View, string> = { trip: TRIP_TITLE_ID, sheet: STOP_TITLE_ID, cards: ACTIVE_CARD_ID };
const focusTargetOf = (state: TripState): string => FOCUS_TARGET[viewOf(state)];

/**
 * Lo de abajo en móvil, según el store: las tarjetas, la hoja de la parada o,
 * en la portada y en la vista general, la hoja del viaje.
 */
export function MobileViewer({ distances, editHref, onDuplicate, origin, author, dragHeight, onDragHeight }: MobileViewerProps) {
  const view = useTripStore(viewOf);

  useKeepFocus(viewOf, focusTargetOf);

  if (view === 'trip') {
    return (
      <TripSheet editHref={editHref} onDuplicate={onDuplicate} origin={origin} author={author} dragHeight={dragHeight} onDragHeight={onDragHeight} />
    );
  }
  return view === 'sheet' ? (
    <BottomSheet distances={distances} onDragHeight={onDragHeight} />
  ) : (
    <StopCarousel distances={distances} />
  );
}
