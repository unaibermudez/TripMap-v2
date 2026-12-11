import { useMemo } from 'react';
import { ChapterTrack } from '@/components/ChapterTrack';
import { CollapsedChapter } from '@/components/CollapsedChapter';
import { selectCurrentChapter } from '@/lib/store';
import { chapterSegments } from '@/lib/timeline';
import { useTripStore } from '@/components/TripStoreProvider';

/**
 * Un solo capítulo abierto, el de la parada activa, con sus paradas; los demás
 * quedan colapsados a ambos lados. El capítulo abierto se deriva de la parada
 * activa (§3), así que cambiar de capítulo no es estado propio de la timeline.
 */
export function Timeline() {
  const trip = useTripStore((state) => state.trip);
  const currentChapter = useTripStore(selectCurrentChapter);

  const segments = useMemo(() => chapterSegments(trip), [trip]);
  const activeIndex = segments.findIndex((segment) => segment.chapter.id === currentChapter.id);

  return (
    <section
      aria-label="Línea de tiempo del viaje"
      // En móvil va dentro de la hoja, que ya pone el fondo; en escritorio es
      // una placa abajo, de margen a margen hasta la tarjeta (en la vista
      // general, hasta el margen derecho).
      className="flex h-[var(--m-rail-h)] shrink-0 overflow-hidden border-b border-hairline md:absolute md:right-[var(--plates-right)] md:bottom-[var(--margin)] md:left-[var(--margin)] md:h-[var(--rail-h)] md:rounded-[3px] md:border md:bg-[rgb(12_18_21/var(--rail-alpha))]"
    >
      {segments.map((segment, index) =>
        index === activeIndex ? (
          <ChapterTrack key={segment.chapter.id} segment={segment} />
        ) : (
          <CollapsedChapter
            key={segment.chapter.id}
            segment={segment}
            side={index < activeIndex ? 'past' : 'future'}
            adjacent={Math.abs(index - activeIndex) === 1}
          />
        ),
      )}
    </section>
  );
}
