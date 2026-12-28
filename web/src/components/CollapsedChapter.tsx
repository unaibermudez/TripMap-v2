import { formatDays } from '@/lib/dates';
import type { ChapterSegment } from '@/lib/timeline';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

interface CollapsedChapterProps {
  segment: ChapterSegment;
  /** Antes o después del capítulo abierto: decide colores, fechas y borde. */
  side: 'past' | 'future';
}

/**
 * Un capítulo que no es el activo: su título y un punto por parada (de su color
 * si ya se ha recorrido, gris si no). Un click entra en él.
 */
export function CollapsedChapter({ segment, side }: CollapsedChapterProps) {
  const tripStore = useTripStoreApi();
  const startDate = useTripStore((state) => state.trip.startDate);
  const { chapter, stopCount } = segment;
  const past = side === 'past';

  return (
    <button
      type="button"
      title={chapter.title}
      aria-label={`Ir al capítulo ${chapter.title}`}
      onClick={() => tripStore.getState().goToChapter(chapter.id)}
      // Interlineado `normal`, como el diseño: con el 1.5 heredado, los 6 px
      // entre título, fechas y puntos se veían bastante más.
      className={`flex w-[148px] min-w-16 shrink cursor-pointer flex-col items-stretch justify-center gap-1.5 overflow-hidden border-hairline px-4 text-left leading-[normal] hover:bg-white/5 ${
        // Lo que queda por delante pesa menos que el capítulo abierto; al
        // pasar por encima recupera el contraste.
        past ? 'border-r' : 'border-l opacity-70 hover:opacity-100 focus-visible:opacity-100'
      }`}
    >
      <span
        className="line-clamp-2 text-[13px] leading-[1.25] font-semibold"
        style={{ color: past ? chapter.color : 'var(--color-secondary-strong)' }}
      >
        {chapter.title}
      </span>
      {past ? null : (
        <span className="truncate font-mono text-[11px] text-muted">
          {formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')}
        </span>
      )}
      <span aria-hidden="true" className="flex gap-[5px] overflow-hidden">
        {Array.from({ length: stopCount }, (_, index) => (
          <span
            key={index}
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: past ? chapter.color : 'rgba(244, 247, 248, 0.35)' }}
          />
        ))}
      </span>
    </button>
  );
}
