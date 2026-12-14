import { formatDays } from '@/lib/dates';
import type { ChapterSegment } from '@/lib/timeline';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

interface CollapsedChapterProps {
  segment: ChapterSegment;
  /** Antes o después del capítulo abierto: decide colores, fechas y borde. */
  side: 'past' | 'future';
  /** Pegado al capítulo abierto. En móvil solo se ven los contiguos. */
  adjacent: boolean;
}

/**
 * Un capítulo que no es el activo. En escritorio, su título y un punto por
 * parada (de su color si ya se ha recorrido, gris si no); en móvil, una flecha
 * hacia él. Un click entra en él.
 */
export function CollapsedChapter({ segment, side, adjacent }: CollapsedChapterProps) {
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
      className={`flex min-w-11 shrink cursor-pointer items-center border-hairline text-left hover:bg-white/5 md:w-[148px] md:min-w-16 md:flex-col md:items-stretch md:justify-center md:gap-1.5 md:overflow-hidden md:px-4 md:leading-[normal] ${
        // Lo que queda por delante pesa menos que el capítulo abierto; al
        // pasar por encima recupera el contraste.
        past ? 'border-r' : 'border-l md:opacity-70 md:hover:opacity-100 md:focus-visible:opacity-100'
      } ${adjacent ? '' : 'max-md:hidden'}`}
    >
      {/* Móvil: el anterior es solo una flecha; el siguiente lleva su título. */}
      <span
        aria-hidden="true"
        className={`flex h-full items-center gap-1.5 text-xs font-semibold whitespace-nowrap text-secondary-strong md:hidden ${
          past ? 'w-11 justify-center' : 'px-3.5'
        }`}
      >
        {past ? <Chevron direction="left" /> : chapter.title}
        {past ? null : <Chevron direction="right" />}
      </span>

      <span
        className="line-clamp-2 text-[13px] leading-[1.25] font-semibold max-md:hidden"
        style={{ color: past ? chapter.color : 'var(--color-secondary-strong)' }}
      >
        {chapter.title}
      </span>
      {past ? null : (
        <span className="truncate font-mono text-[11px] text-muted max-md:hidden">
          {formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')}
        </span>
      )}
      <span aria-hidden="true" className="flex gap-[5px] overflow-hidden max-md:hidden">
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

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      width="8"
      height="12"
      viewBox="0 0 8 12"
      aria-hidden="true"
      className="fill-none stroke-current stroke-[1.5]"
    >
      <path d={direction === 'right' ? 'M1.5 1.5 6 6l-4.5 4.5' : 'M6.5 1.5 2 6l4.5 4.5'} />
    </svg>
  );
}
