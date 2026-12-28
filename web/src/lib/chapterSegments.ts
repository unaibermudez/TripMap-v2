import type { Chapter, Trip } from '@/lib/schema';

/** Un capítulo y el tramo de `trip.stops` que ocupa. */
export interface ChapterSegment {
  chapter: Chapter;
  /** Índice de su primera parada en `trip.stops`. */
  startIndex: number;
  stopCount: number;
}

/**
 * Los capítulos como bandas contiguas, en el orden del viaje. Las paradas de
 * cada capítulo van seguidas (§4).
 */
export function chapterSegments(trip: Trip): ChapterSegment[] {
  const byId = new Map(trip.chapters.map((chapter) => [chapter.id, chapter]));
  const segments: ChapterSegment[] = [];

  for (const [index, stop] of trip.stops.entries()) {
    const open = segments.at(-1);
    if (open?.chapter.id === stop.chapterId) {
      open.stopCount += 1;
      continue;
    }

    const chapter = byId.get(stop.chapterId);
    if (chapter === undefined) {
      throw new Error(
        `La parada "${stop.id}" apunta al capítulo "${stop.chapterId}", que no ` +
          'existe: los datos no han pasado por el loader.',
      );
    }
    segments.push({ chapter, startIndex: index, stopCount: 1 });
  }

  return segments;
}
