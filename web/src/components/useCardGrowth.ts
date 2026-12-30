import { useTripStore } from '@/components/TripStoreProvider';
import { cardPhotoHeight } from '@/lib/layout';
import { selectCurrentStop } from '@/lib/store';

/** El alto de la foto de la tarjeta de móvil ahora mismo; 0 de camino o si no crece. */
export function useCardGrowth(viewportHeight: number): number {
  return useTripStore((state) =>
    state.arrival === 'travelling' ? 0 : cardPhotoHeight(selectCurrentStop(state).photos[0], viewportHeight),
  );
}
