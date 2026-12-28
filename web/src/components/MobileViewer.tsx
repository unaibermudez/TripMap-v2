import { useEffect } from 'react';
import { ACTIVE_CARD_ID, BottomSheet } from '@/components/BottomSheet';
import { STOP_TITLE_ID } from '@/components/StopMeta';
import { StopCarousel } from '@/components/StopCarousel';
import { TRIP_TITLE_ID } from '@/components/TripOverview';
import { TripSheet } from '@/components/TripSheet';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import type { TripState } from '@/lib/store';

interface MobileViewerProps {
  distances: Record<string, number>;
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
}

type View = 'trip' | 'sheet' | 'cards';

const viewOf = (state: TripState): View => (state.isOverview ? 'trip' : state.isPanelOpen ? 'sheet' : 'cards');

/** Dónde queda el foco en cada vista si lo que lo tenía se ha ido. */
const FOCUS_TARGET: Record<View, string> = { trip: TRIP_TITLE_ID, sheet: STOP_TITLE_ID, cards: ACTIVE_CARD_ID };

/**
 * Lo de abajo en móvil, según el store: las tarjetas, la hoja de la parada o,
 * en la portada y en la vista general, la hoja del viaje.
 */
export function MobileViewer({ distances, editHref, onDuplicate, dragHeight, onDragHeight }: MobileViewerProps) {
  const tripStore = useTripStoreApi();
  const view = useTripStore(viewOf);

  // Al cambiar de vista, por un botón o por «atrás», el foco no puede caer al
  // `body`. Se mira quién lo tiene antes de que React repinte.
  useEffect(
    () =>
      tripStore.subscribe((state, previous) => {
        if (viewOf(state) === viewOf(previous)) return;
        if (document.activeElement === null || document.activeElement === document.body) return;
        requestAnimationFrame(() => {
          const active = document.activeElement;
          if (active !== null && active !== document.body && active.checkVisibility({ visibilityProperty: true })) return;
          document.getElementById(FOCUS_TARGET[viewOf(tripStore.getState())])?.focus({ preventScroll: true });
        });
      }),
    [tripStore],
  );

  if (view === 'trip') {
    return (
      <TripSheet editHref={editHref} onDuplicate={onDuplicate} dragHeight={dragHeight} onDragHeight={onDragHeight} />
    );
  }
  return view === 'sheet' ? (
    <BottomSheet distances={distances} onDragHeight={onDragHeight} />
  ) : (
    <StopCarousel distances={distances} />
  );
}
