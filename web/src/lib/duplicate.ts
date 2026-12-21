import type { components } from '@/api/schema';
import { formatDays } from '@/lib/dates';

export type DuplicateRequest = components['schemas']['DuplicateTripRequest'];

interface ScheduleChapter {
  title: string;
  stops: readonly { dayStart: number; dayEnd?: number | null | undefined }[];
}

export interface ChapterSchedule {
  title: string;
  /** «días 1 a 2» o «día 3»: lo que dice el itinerario, sin fechas. */
  days: string;
  /** Las fechas que salen con el día 1 elegido: «12–13 jun 2027». */
  dates: string;
}

const lastDay = (stop: { dayStart: number; dayEnd?: number | null | undefined }): number => stop.dayEnd ?? stop.dayStart;

function range(first: number, last: number): string {
  return first === last ? `día ${first}` : `días ${first} a ${last}`;
}

/** Los días que ocupa cada capítulo y, con el día 1 elegido, en qué fechas caen. Los capítulos sin paradas se omiten. */
export function chapterSchedule(chapters: readonly ScheduleChapter[], startDate: string): ChapterSchedule[] {
  const schedule: ChapterSchedule[] = [];
  for (const chapter of chapters) {
    if (chapter.stops.length === 0) continue;
    const first = Math.min(...chapter.stops.map((stop) => stop.dayStart));
    const last = Math.max(...chapter.stops.map(lastDay));
    schedule.push({ title: chapter.title, days: range(first, last), dates: formatDays(startDate, first, last) });
  }
  return schedule;
}

/** El viaje entero, de su primer a su último día, con las fechas que salen. */
export function tripSchedule(chapters: readonly ScheduleChapter[], startDate: string): { days: string; dates: string } | null {
  const stops = chapters.flatMap((chapter) => chapter.stops);
  if (stops.length === 0) return null;
  const first = Math.min(...stops.map((stop) => stop.dayStart));
  const last = Math.max(...stops.map(lastDay));
  return { days: range(first, last), dates: formatDays(startDate, first, last) };
}

/** Una fecha `AAAA-MM-DD` que existe en el calendario (el 31 de febrero no). */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export const MAX_TITLE = 200;

/** Errores por campo del formulario de duplicar; vacío si se puede enviar. */
export function validateDuplicate(values: { title: string; startDate: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  const title = values.title.trim();
  if (title === '') errors['title'] = 'Pon un nombre al viaje.';
  else if (title.length > MAX_TITLE) errors['title'] = `El nombre admite como mucho ${MAX_TITLE} caracteres.`;
  if (values.startDate === '') errors['startDate'] = 'Elige el día en que empieza.';
  else if (!isIsoDate(values.startDate)) errors['startDate'] = 'Esa fecha no existe.';
  return errors;
}

/** El cuerpo que espera la API: título sin espacios sobrantes y la fecha tal cual. */
export const toRequest = (values: { title: string; startDate: string }): DuplicateRequest => ({
  title: values.title.trim(),
  startDate: values.startDate,
});
