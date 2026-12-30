import { useMemo } from 'react';
import { chapterDetail, chapterStartLabel } from '@/lib/panelText';
import { isUndivided } from '@/lib/defaultChapter';
import { chapterSegments } from '@/lib/chapterSegments';
import { useTripStore } from '@/components/TripStoreProvider';

/**
 * Cabecera que marca la entrada en un capítulo: solo en su primera parada, en
 * el color del capítulo, con su nombre, su subtítulo, sus fechas y cuántas
 * paradas tiene. Así el cambio de capítulo se nota al leer. En la hoja del móvil
 * (`compact`) es una línea bajo la foto, para que no la empuje fuera.
 */
export function ChapterStart({ compact = false }: { compact?: boolean }) {
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const segments = useMemo(() => chapterSegments(trip), [trip]);

  const position = segments.findIndex((segment) => segment.startIndex === currentStopIndex);
  const segment = segments[position];
  if (segment === undefined || isUndivided(trip.chapters)) return null;
  const { chapter } = segment;

  if (compact) {
    return (
      <section aria-label={`Capítulo ${chapter.title}`} className="px-4 pt-3 text-[13px] leading-[1.4]">
        <p className="font-semibold" style={{ color: chapter.color }}>
          Capítulo {position + 1} de {segments.length} · {chapter.title}
        </p>
        <p className="text-secondary">
          {chapter.subtitle !== undefined && `${chapter.subtitle} · `}
          {chapterDetail(trip.startDate, segment)}
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label={`Capítulo ${chapter.title}`}
      className="flex flex-col gap-1 border-b px-4 pt-3.5 pb-3.5 md:gap-1.5 md:pt-4 md:pb-4"
      style={{
        backgroundColor: `color-mix(in srgb, ${chapter.color} 10%, transparent)`,
        borderColor: `color-mix(in srgb, ${chapter.color} 30%, transparent)`,
      }}
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-mono text-[10px] leading-[1.3] tracking-[0.14em] uppercase md:text-[11px]">
        <span style={{ color: chapter.color }}>
          {chapterStartLabel(position + 1, segments.length)}
        </span>
        <span className="tracking-normal text-secondary normal-case">{chapterDetail(trip.startDate, segment)}</span>
      </p>
      <p className="font-serif text-[26px] leading-[1.05] font-medium text-title">
        {chapter.title}
      </p>
      {/* El subtítulo solo cuando hay alto de sobra: en una ventana baja
          empujaría el título de la parada fuera de la tarjeta. */}
      {chapter.subtitle !== undefined && (
        <p className="text-sm leading-[1.45] text-secondary-strong md:hidden md:text-[15px] md:[@media(min-height:860px)]:block">
          {chapter.subtitle}
        </p>
      )}
    </section>
  );
}
