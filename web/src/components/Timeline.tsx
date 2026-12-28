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
      // Una placa abajo, de margen a margen hasta la tarjeta (en la vista
      // general, hasta el margen derecho). En móvil no hay línea de tiempo.
      className="map-plate absolute right-[var(--plates-right)] bottom-[var(--margin)] left-[var(--margin)] flex h-[var(--rail-h)] shrink-0 overflow-hidden border-b-0 [--plate-alpha:var(--rail-alpha)]"
    >
      {segments.map((segment, index) =>
        index === activeIndex ? (
          <ChapterTrack key={segment.chapter.id} segment={segment} />
        ) : (
          <CollapsedChapter
            key={segment.chapter.id}
            segment={segment}
            side={index < activeIndex ? 'past' : 'future'}
          />
        ),
      )}
    </section>
  );
}
