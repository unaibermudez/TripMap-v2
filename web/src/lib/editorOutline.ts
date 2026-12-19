import type { DraftChapter } from '@/lib/editor';

/** Capítulos plegados por el usuario, por id. Los que no están, se ven abiertos. */
export type Collapsed = Readonly<Record<string, true>>;

/** Un capítulo se ve abierto salvo que se haya plegado; con la parada seleccionada dentro, siempre. */
export function chapterExpanded(collapsed: Collapsed, chapterId: string, hasSelectedStop: boolean): boolean {
  return hasSelectedStop || collapsed[chapterId] === undefined;
}

/** Pliega o despliega un capítulo. `expanded` es lo que se ve ahora, que puede no coincidir con `collapsed`. */
export function toggleChapter(collapsed: Collapsed, chapterId: string, expanded: boolean): Collapsed {
  if (expanded) return { ...collapsed, [chapterId]: true };
  const { [chapterId]: _removed, ...rest } = collapsed;
  return rest;
}

/** «Días 1 a 3 · 2 paradas»: lo que se ve del capítulo cuando está plegado. */
export function chapterSummary(chapter: Pick<DraftChapter, 'stops'>): string {
  const count = chapter.stops.length;
  const stops = count === 1 ? '1 parada' : `${count} paradas`;
  if (count === 0) return 'Sin paradas';
  const days = chapter.stops.flatMap((stop) => (stop.dayEnd === null ? [stop.dayStart] : [stop.dayStart, stop.dayEnd]));
  const from = Math.min(...days);
  const to = Math.max(...days);
  return `${from === to ? `Día ${from}` : `Días ${from} a ${to}`} · ${stops}`;
}

/** Un viaje sin capítulos enseña la guía de tres pasos en vez de la lista. */
export function isEmptyDraft(chapters: readonly unknown[]): boolean {
  return chapters.length === 0;
}
