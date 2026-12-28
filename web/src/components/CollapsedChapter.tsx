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
      className={`flex w-[148px] min-w-16 shrink cursor-pointer flex-col items-stretch justify-center gap-1.5 overflow-hidden border-hairline px-4 text-left leading-[normal] hover:bg-white/5 @max-4xl:w-8 @max-4xl:min-w-3 @max-4xl:items-center @max-4xl:px-0 ${
        // Lo que queda por delante pesa menos que el capítulo abierto; al
        // pasar por encima recupera el contraste.
        past ? 'border-r' : 'border-l opacity-70 hover:opacity-100 focus-visible:opacity-100'
      }`}
    >
      <span
        className="line-clamp-2 text-[13px] leading-[1.25] font-semibold @max-4xl:hidden"
        style={{ color: past ? chapter.color : 'var(--color-secondary-strong)' }}
      >
        {chapter.title}
      </span>
      {past ? null : (
        <span className="truncate font-mono text-[11px] text-muted @max-4xl:hidden">
          {formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')}
        </span>
      )}
      {/* Estrecho, de cada capítulo queda una barra de su color; el nombre sigue en el botón. */}
      <span
        aria-hidden="true"
        className="hidden h-9 w-1 rounded-full @max-4xl:block"
        style={{ backgroundColor: chapter.color }}
      />
      <span aria-hidden="true" className="flex gap-[5px] overflow-hidden @max-4xl:hidden">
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
