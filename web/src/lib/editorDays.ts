/**
 * El editor visto como una lista de paradas por días: crear una desde un lugar,
 * cambiarla de día, quitarla y deshacerlo. Los capítulos los pone y los quita
 * esta capa, para que quien solo escribe sitios no tenga que saber que existen.
 */
import { formatWeekDay, dayToIso } from '@/lib/dates';
import { drivingLabel } from '@/lib/days';
import { DEFAULT_CHAPTER_TITLE } from '@/lib/defaultChapter';
import type { Leg } from '@/lib/distances';
import { isIsoDate } from '@/lib/duplicate';
import {
  addChapter,
  addStop,
  allStops,
  keepArrival,
  normalized,
  onDay,
  randomId,
  removeStop,
  updateChapter,
  updateStop,
  withoutEmptyChapters,
  type Draft,
  type DraftChapter,
  type DraftStop,
  type IdGenerator,
} from '@/lib/editor';

const MAX_DAY = 3650;

/** Lo que se sabe del lugar al crear la parada; sin coordenadas, se coloca después con un clic en el mapa. */
export interface NewStop {
  name: string;
  country: string | null;
  coords: number[];
}

/** El último día que ocupa el viaje; 1 si aún no tiene paradas. */
export function lastDay(draft: Draft): number {
  const days = allStops(draft).map((stop) => stop.dayEnd ?? stop.dayStart);
  return Math.max(1, ...days.filter(Number.isFinite));
}

/** Los días que ofrece el selector de una parada: los del viaje y uno más. */
export function dayOptions(draft: Draft): number[] {
  return Array.from({ length: Math.min(MAX_DAY, lastDay(draft) + 1) }, (_, i) => i + 1);
}

/** Añade una parada al final del viaje, en `day`. La primera trae consigo su capítulo. */
export function appendStop(draft: Draft, place: NewStop, day: number, newId: IdGenerator = randomId): { draft: Draft; stopId: string } {
  let base = draft;
  if (base.chapters.length === 0) {
    base = addChapter(base, newId);
    base = updateChapter(base, base.chapters[0]?.id ?? '', { title: DEFAULT_CHAPTER_TITLE });
  }
  const added = addStop(base, base.chapters.at(-1)?.id ?? '', newId);
  const stopId = allStops(added).at(-1)?.id ?? '';
  return {
    draft: updateStop(added, stopId, {
      name: place.name,
      title: place.name,
      coords: place.coords,
      dayStart: day,
      ...(place.country === null ? {} : { country: place.country }),
    }),
    stopId,
  };
}

/**
 * Cambia la parada de día (conserva cuántos dura). Si ahí los días irían hacia
 * atrás, pasa al final de ese día y, si hace falta, al capítulo que lo tiene.
 */
export function setStopDay(draft: Draft, stopId: string, day: number): Draft {
  const all = draft.chapters.flatMap((chapter) => chapter.stops.map((stop) => ({ stop, chapterId: chapter.id })));
  const index = all.findIndex(({ stop }) => stop.id === stopId);
  const current = all[index];
  if (current === undefined || current.stop.dayStart === day) return draft;

  const stop = onDay(current.stop, day);
  const inOrder = (all[index - 1]?.stop.dayStart ?? 1) <= day && day <= (all[index + 1]?.stop.dayStart ?? day);
  if (inOrder) return updateStop(draft, stopId, stop);

  const others = all.filter((entry) => entry !== current);
  const at = others.findLastIndex((entry) => entry.stop.dayStart <= day) + 1;
  const before = others[at - 1]?.chapterId;
  const after = others[at]?.chapterId;
  const chapterId = current.chapterId === before || current.chapterId === after ? current.chapterId : (before ?? after);
  const position = others.slice(0, at).filter((entry) => entry.chapterId === chapterId).length;
  const moved = normalized({
    chapters: draft.chapters.map((chapter) => {
      const stops = chapter.stops.filter((candidate) => candidate.id !== stopId);
      return chapter.id === chapterId ? { ...chapter, stops: stops.toSpliced(position, 0, stop) } : { ...chapter, stops };
    }),
  });
  return keepArrival(draft, withoutEmptyChapters(moved));
}

/** Lo que hace falta para devolver a su sitio una parada quitada, o movida si con ello desapareció su capítulo. */
export interface RemovedStop {
  stop: DraftStop;
  /** Su posición en el capítulo. */
  index: number;
  /** El capítulo, que puede haber desaparecido con ella. */
  chapter: Omit<DraftChapter, 'stops'>;
  chapterIndex: number;
  /** La llegada de la siguiente, si la ha perdido al pasar a ser la primera del viaje. */
  next: Pick<DraftStop, 'id' | 'arrivalMode' | 'arrivalVia'> | null;
}

export function takeStop(draft: Draft, stopId: string): { draft: Draft; removed: RemovedStop } | null {
  const chapterIndex = draft.chapters.findIndex((chapter) => chapter.stops.some((stop) => stop.id === stopId));
  const found = draft.chapters[chapterIndex];
  if (found === undefined) return null;
  const { stops, ...chapter } = found;
  const index = stops.findIndex((stop) => stop.id === stopId);
  const stop = stops[index];
  if (stop === undefined) return null;
  const all = allStops(draft);
  const next = all[0]?.id === stopId ? all[1] : undefined;
  return {
    draft: withoutEmptyChapters(removeStop(draft, stopId)),
    removed: {
      stop,
      index,
      chapter,
      chapterIndex,
      next: next === undefined ? null : { id: next.id, arrivalMode: next.arrivalMode, arrivalVia: next.arrivalVia },
    },
  };
}

/**
 * Si llevar una parada de `before` a `after` ha dejado sin paradas su capítulo, y
 * por eso ya no está, lo que hace falta para recuperarlo.
 */
export function lostChapter(before: Draft, after: Draft, stopId: string): RemovedStop | null {
  const taken = takeStop(before, stopId);
  if (taken === null || after.chapters.some((chapter) => chapter.id === taken.removed.chapter.id)) return null;
  return taken.removed;
}

/** La parada como está ahora, con el día y la llegada que tenía. */
export function backInPlace(current: DraftStop, original: DraftStop): DraftStop {
  const arrival = current.arrivalMode === null ? { arrivalMode: original.arrivalMode, arrivalVia: original.arrivalVia } : {};
  return { ...onDay(current, original.dayStart), ...arrival };
}

/** Dónde cabe el día de una parada: el sitio más cercano a `wanted` en el que ni la anterior ni la siguiente lo desordenan. */
function placeForDay(stops: readonly DraftStop[], day: number, wanted: number, from = 0, to = stops.length): number | undefined {
  const fits = (at: number) => !((stops[at - 1]?.dayStart ?? day) > day) && !((stops[at]?.dayStart ?? day) < day);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .filter(fits)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
}

/** El capítulo que vuelve, en el hueco donde sus días cuadran; si no hay ninguno, parte el que abarca su día. */
function withChapter(draft: Draft, chapter: DraftChapter, chapterIndex: number, day: number): DraftChapter[] {
  const wanted = Math.min(chapterIndex, draft.chapters.length);
  const starts = [0];
  for (const { stops } of draft.chapters) starts.push((starts.at(-1) ?? 0) + stops.length);
  const all = allStops(draft);
  const gap = starts
    .map((start, i) => ({ start, i }))
    .filter(({ start }) => placeForDay(all, day, start, start, start) !== undefined)
    .sort((a, b) => Math.abs(a.i - wanted) - Math.abs(b.i - wanted))[0]?.i;
  if (gap !== undefined) return draft.chapters.toSpliced(gap, 0, chapter);

  const at = all.findLastIndex((stop) => stop.dayStart <= day) + 1;
  const split = starts.findLastIndex((start) => start < at);
  const cut = at - (starts[split] ?? 0);
  return draft.chapters.flatMap((other, i) =>
    i === split ? [{ ...other, stops: other.stops.slice(0, cut) }, { ...chapter, stops: [...chapter.stops, ...other.stops.slice(cut)] }] : [other],
  );
}

/**
 * Devuelve a su sitio una parada quitada o, si sigue en el viaje, la que dejó sin
 * paradas su capítulo; y con ella el capítulo. Lo que se haya editado entretanto
 * se queda y su día no cambia: si su hueco ya no respeta el orden de los días, va
 * al más cercano que sí.
 */
export function restoreStop(draft: Draft, removed: RemovedStop): Draft {
  const { index, chapter, chapterIndex, next } = removed;
  const moved = takeStop(draft, removed.stop.id);
  if (moved !== null) return restoreStop(moved.draft, { ...removed, stop: backInPlace(moved.removed.stop, removed.stop) });

  const all = allStops(draft);
  // Con el slug ya cogido por otra, el servidor le pone uno nuevo.
  const stop = all.some((other) => other.slug !== '' && other.slug === removed.stop.slug) ? { ...removed.stop, slug: '' } : removed.stop;
  // Si mientras tanto se ha empezado otro viaje desde cero, su capítulo por defecto es el mismo.
  const only = draft.chapters.length === 1 && chapter.title === DEFAULT_CHAPTER_TITLE ? draft.chapters[0] : undefined;
  const home = draft.chapters.find((other) => other.id === chapter.id) ?? (only?.title === DEFAULT_CHAPTER_TITLE ? only : undefined);
  let restored: Draft;
  if (home === undefined) {
    restored = { chapters: withChapter(draft, { ...chapter, stops: [stop] }, chapterIndex, stop.dayStart) };
  } else {
    const start = all.findIndex((other) => other.id === home.stops[0]?.id);
    const wanted = start + Math.min(index, home.stops.length);
    const at = placeForDay(all, stop.dayStart, wanted, start, start + home.stops.length);
    restored =
      at === undefined
        ? // Ya no cabe en su capítulo: al hueco más cercano que respeta su día.
          insertAt(draft, stop, placeForDay(all, stop.dayStart, wanted) ?? wanted)
        : { chapters: draft.chapters.map((other) => (other === home ? { ...other, stops: other.stops.toSpliced(at - start, 0, stop) } : other)) };
  }
  const follower = next === null ? undefined : all.find((other) => other.id === next.id);
  const lostArrival = follower !== undefined && follower.arrivalMode === null && follower.arrivalVia.length === 0;
  restored = normalized(restored);
  return keepArrival(
    draft,
    next !== null && lostArrival ? updateStop(restored, next.id, { arrivalMode: next.arrivalMode, arrivalVia: next.arrivalVia }) : restored,
  );
}

/** Mete la parada en la posición `at` de todo el viaje, en el capítulo de la que tiene delante. */
function insertAt(draft: Draft, stop: DraftStop, at: number): Draft {
  let start = 0;
  let done = false;
  return {
    chapters: draft.chapters.map((chapter) => {
      const position = at - start;
      start += chapter.stops.length;
      if (done || position > chapter.stops.length) return chapter;
      done = true;
      return { ...chapter, stops: chapter.stops.toSpliced(position, 0, stop) };
    }),
  };
}

/** Una fila de la lista del editor. */
export interface StopRow {
  stop: DraftStop;
  /** Número de la parada en todo el viaje. */
  number: number;
  chapter: DraftChapter;
  chapterIndex: number;
  isFirstInChapter: boolean;
  isLastInChapter: boolean;
  /** Encabeza su día: la primera del viaje, la primera de un capítulo visible o la que cambia de día. */
  startsDay: boolean;
}

/** Las paradas en el orden del viaje, con lo que hace falta para agruparlas por día y por capítulo. */
export function stopRows(draft: Draft): StopRow[] {
  const rows: StopRow[] = [];
  draft.chapters.forEach((chapter, chapterIndex) => {
    chapter.stops.forEach((stop, i) => {
      rows.push({
        stop,
        number: rows.length + 1,
        chapter,
        chapterIndex,
        isFirstInChapter: i === 0,
        isLastInChapter: i === chapter.stops.length - 1,
        startsDay: i === 0 || rows.at(-1)?.stop.dayStart !== stop.dayStart,
      });
    });
  });
  return rows;
}

/** «Vie 1 may», o `undefined` si el viaje no tiene fecha de inicio (o se está escribiendo). */
export function dayDate(startDate: string, day: number): string | undefined {
  return isIsoDate(startDate) && Number.isFinite(day) ? formatWeekDay(dayToIso(startDate, day)) : undefined;
}

/**
 * De qué depende el tramo que llega a cada parada: los dos extremos, el modo y
 * los puntos de paso. Mientras no cambie, su distancia sigue valiendo.
 */
export function legKeys(draft: Draft): Record<string, string> {
  const stops = allStops(draft);
  return Object.fromEntries(
    stops.slice(1).map((stop, i) => [stop.id, JSON.stringify([stops[i]?.coords, stop.coords, stop.arrivalMode, stop.arrivalVia])]),
  );
}

/** «4 paradas, 311 km en coche». */
export function routeSummary(draft: Draft, legs: Readonly<Record<string, Leg>>): string {
  const stops = allStops(draft);
  const meters = Object.fromEntries(Object.entries(legs).map(([id, leg]) => [id, leg.distanceM]));
  const driving = drivingLabel(
    stops.map(({ id, arrivalMode }) => ({ id, arrivalMode: arrivalMode ?? undefined })),
    meters,
  );
  return [stops.length === 1 ? '1 parada' : `${stops.length} paradas`, ...(driving === undefined ? [] : [driving])].join(', ');
}
