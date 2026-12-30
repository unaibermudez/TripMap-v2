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

/**
 * Lo que se lleva la copia. `route` solo existe cuando no se copia entero (no es
 * una idea) o cuando no hay nada que copiar; `all` es la frase para quien ya
 * tiene sesión.
 */
export function copyNotes(stops: number, idea: boolean, author: string | undefined): { route: string | undefined; all: string } {
  const only = 'Solo la ves tú.';
  if (stops === 0) {
    const empty = 'Este viaje todavía no tiene paradas, así que tu copia empieza vacía.';
    return { route: empty, all: `${empty} ${only}` };
  }
  // Solo una idea se copia entera: de cualquier otro viaje, la ruta, y no lo que cuenta su autor.
  if (idea) return { route: undefined, all: `${stops === 1 ? 'La parada, con su texto y sus fotos.' : `Las ${stops} paradas, con sus textos y fotos.`} ${only}` };
  const what = stops === 1 ? 'la parada con su día' : `las ${stops} paradas con sus días`;
  const rest = author === undefined ? 'se quedan en el viaje original' : `son de ${author} y se quedan en su viaje`;
  const route = `Te llevas la ruta y ${what}. Las fotos y el relato ${rest}.`;
  return { route, all: `${route} ${only}` };
}
