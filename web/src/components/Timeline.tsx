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
      // Una placa abajo, en lo que deja el panel. En móvil no hay línea de
      // tiempo. Es un `@container`: con poco ancho los capítulos se estrechan.
      className="map-plate @container absolute right-[var(--margin)] bottom-[var(--margin)] left-[calc(var(--panel-w)+var(--margin))] flex h-[var(--rail-h)] shrink-0 overflow-hidden border-b-0 [--plate-alpha:var(--rail-alpha)]"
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
