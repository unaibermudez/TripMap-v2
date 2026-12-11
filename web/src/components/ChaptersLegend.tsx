import { useMemo } from 'react';
import { legendDetail } from '@/lib/panelText';
import { chapterSegments } from '@/lib/timeline';
import { useTripStore } from '@/components/TripStoreProvider';

const TITLE_ID = 'chapters-legend-title';

/**
 * Los capítulos del viaje con su color, sus fechas y cuántas paradas tienen.
 * Solo en la vista general de escritorio, abajo a la derecha sobre el raíl: es
 * la clave de los colores de la ruta cuando se ve entera.
 */
export function ChaptersLegend() {
  const trip = useTripStore((state) => state.trip);
  const segments = useMemo(() => chapterSegments(trip), [trip]);

  return (
    <section
      aria-labelledby={TITLE_ID}
      className="plate absolute right-[var(--margin)] bottom-[var(--legend-bottom)] hidden w-[var(--chip-w)] flex-col gap-2.5 px-4 py-3.5 md:flex"
    >
      <p
        id={TITLE_ID}
        className="font-mono text-[10px] leading-[1.3] tracking-[0.12em] text-muted uppercase"
      >
        Capítulos
      </p>
      <ul className="flex flex-col gap-2.5">
        {segments.map((segment) => (
          <li key={segment.chapter.id} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="h-1 w-[22px] shrink-0"
              style={{ backgroundColor: segment.chapter.color }}
            />
            <span className="min-w-0 flex-1 truncate text-sm leading-[1.3] font-semibold text-title">
              {segment.chapter.title}
            </span>
            <span className="shrink-0 font-mono text-[11px] text-secondary">
              {legendDetail(trip.startDate, segment)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
