import { BottomSheet } from '@/components/BottomSheet';
import { ChaptersLegend } from '@/components/ChaptersLegend';
import { OverviewChip } from '@/components/OverviewChip';
import { StopCarousel } from '@/components/StopCarousel';
import { useTripStore } from '@/components/TripStoreProvider';

interface MobileViewerProps {
  distances: Record<string, number>;
  onDragHeight: (height: number | null) => void;
}

/**
 * Lo de abajo en móvil, según el store: las tarjetas, la hoja de la parada o,
 * en la vista general, la ficha y los capítulos.
 */
export function MobileViewer({ distances, onDragHeight }: MobileViewerProps) {
  const isOverview = useTripStore((state) => state.isOverview);
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);

  if (isOverview) {
    return (
      <div className="absolute inset-x-0 bottom-0 z-[3] flex h-[var(--sheet-h)] flex-col overflow-hidden rounded-t-[22px] border-t border-line bg-plate">
        <aside aria-label="Detalle de la parada" className="shrink-0 border-b border-hairline">
          <OverviewChip />
        </aside>
        <ChaptersLegend inSheet />
      </div>
    );
  }
  return isPanelOpen ? (
    <BottomSheet distances={distances} onDragHeight={onDragHeight} />
  ) : (
    <StopCarousel distances={distances} />
  );
}
