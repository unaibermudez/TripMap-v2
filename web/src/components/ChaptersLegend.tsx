import { useMemo } from 'react';
import { legendDetail } from '@/lib/panelText';
import { chapterSegments } from '@/lib/timeline';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const TITLE_ID = 'chapters-legend-title';

/**
 * Los capítulos del viaje con su color, sus fechas y cuántas paradas tienen.
 * En la vista general (y en la portada de escritorio); en móvil, dentro de la
 * hoja de abajo (`inSheet`), y en escritorio, abajo a la derecha. Es la clave de los colores de la ruta cuando se ve entera, y cada capítulo es
 * un botón que lleva a su primera parada.
 */
export function ChaptersLegend({ inSheet = false }: { inSheet?: boolean }) {
  const store = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const isIntro = useTripStore((state) => state.isIntro);
  const segments = useMemo(() => chapterSegments(trip), [trip]);

  return (
    <nav
      aria-labelledby={TITLE_ID}
      className={
        inSheet
          ? 'thin-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2 pt-3 pb-2'
          : 'map-plate absolute right-[var(--margin)] bottom-[var(--legend-bottom)] hidden w-[var(--chip-w)] flex-col gap-1.5 px-2 pt-3.5 pb-2 md:flex'
      }
    >
      <div className="flex items-baseline justify-between gap-3 px-2.5 pb-1">
        <h2
          id={TITLE_ID}
          className="font-mono text-[10px] leading-[1.3] font-normal tracking-[0.12em] text-muted uppercase"
        >
          Capítulos
        </h2>
        {isIntro && <span className="text-xs text-muted">o empieza por uno</span>}
      </div>
      <ul className="flex flex-col">
        {segments.map((segment) => (
          <li key={segment.chapter.id}>
            <button
              type="button"
              aria-label={`Ir al capítulo ${segment.chapter.title}`}
              onClick={() => store.getState().goToChapter(segment.chapter.id)}
              className="group flex min-h-11 md:min-h-10 w-full cursor-pointer items-center gap-3 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/[0.07]"
            >
              <span
                aria-hidden="true"
                className="h-1 w-[22px] shrink-0"
                style={{ backgroundColor: segment.chapter.color }}
              />
              <span className="min-w-0 flex-1 text-sm leading-[1.3] font-semibold text-title">
                {segment.chapter.title}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-secondary">
                {legendDetail(trip.startDate, segment)}
              </span>
              <svg
                width={14}
                height={14}
                viewBox="0 0 16 16"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                className="shrink-0 text-title opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                <path d="M6 3l5 5-5 5" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
