/** El viaje por días, para las fichas, la lista y la búsqueda del visor en móvil. */
import { isUndivided } from '@/lib/defaultChapter';
import { formatDays, tripDayCount } from '@/lib/dates';
import { formatDistance } from '@/lib/distances';
import { writtenStopDate } from '@/lib/panelText';
import type { Stop, Trip } from '@/lib/schema';
import { travelModeLabel } from '@/lib/travel';

export interface DayStop {
  stop: Stop;
  /** Posición en `trip.stops`. */
  index: number;
}

export interface DayGroup {
  /** El día en que empiezan sus paradas. */
  day: number;
  /** "Día 3", o "Días 3–5" si todas sus paradas se quedan hasta después. */
  label: string;
  /** La fecha escrita del grupo ("Sábado 2 de mayo"), si el viaje tiene fecha de inicio. */
  date: string | undefined;
  /** El capítulo, o los capítulos si el día cae a caballo entre dos. */
  chapters: string;
  /** "105 km en coche": lo que se conduce para llegar a sus paradas, si se sabe. */
  driving: string | undefined;
  stops: DayStop[];
}

/**
 * "105 km en coche", o `undefined` sin ningún tramo que sumar. Un tramo cuenta
 * entero el día en que empieza la parada a la que llega, aunque se salga la
 * víspera o la parada dure varios días. Solo los que van en coche y tienen ruta
 * por carretera (`distances`, por parada de llegada); si a alguno en coche le
 * falta (pendiente o fallida), la suma se queda corta y es "al menos 40 km en coche".
 */
export function drivingLabel(
  stops: readonly Pick<Stop, 'id' | 'arrivalMode'>[],
  distances: Readonly<Record<string, number>>,
): string | undefined {
  let meters = 0;
  let missing = false;
  for (const { id, arrivalMode } of stops) {
    if (arrivalMode !== 'car') continue;
    const leg = distances[id];
    if (leg === undefined) missing = true;
    else meters += leg;
  }
  if (meters === 0) return undefined;
  return `${missing ? AT_LEAST : ''}${formatDistance(meters)} ${travelModeLabel('car')}`;
}

const AT_LEAST = 'al menos ';

/** Las paradas agrupadas por el día en que empiezan, en el orden del viaje. */
export function dayGroups(
  trip: Pick<Trip, 'stops' | 'chapters' | 'startDate'>,
  distances: Readonly<Record<string, number>> = {},
): DayGroup[] {
  const byDay = new Map<number, DayStop[]>();
  trip.stops.forEach((stop, index) => {
    const group = byDay.get(stop.dayStart);
    if (group === undefined) byDay.set(stop.dayStart, [{ stop, index }]);
    else group.push({ stop, index });
  });

  return Array.from(byDay, ([day, stops]) => {
    // El rango solo si vale para todas: si no, "Días 1–2" y "Días 2–3" se pisarían.
    const end = Math.min(...stops.map(({ stop }) => stop.dayEnd ?? stop.dayStart));
    const ids = new Set(stops.map(({ stop }) => stop.chapterId));
    return {
      day,
      label: formatDays(undefined, day, end),
      date: writtenStopDate(trip.startDate, { dayStart: day, dayEnd: end }),
      chapters: (isUndivided(trip.chapters) ? [] : trip.chapters)
        .filter((chapter) => ids.has(chapter.id))
        .map((chapter) => chapter.title)
        .join(' · '),
      driving: drivingLabel(stops.map(({ stop }) => stop), distances),
      stops,
    };
  });
}

/** Letras que no se descomponen en letra y tilde: "thingvellir" tiene que encontrar "Þingvellir". */
const PLAIN_LETTERS: Record<string, string> = { þ: 'th', ð: 'd', æ: 'ae', ø: 'o', ß: 'ss', œ: 'oe', ł: 'l' };

/** Sin tildes ni mayúsculas. */
export function searchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[þðæøßœł]/g, (letter) => PLAIN_LETTERS[letter] ?? letter)
    .trim();
}

/** Las paradas cuyo nombre o título contienen `query`; los días que se quedan sin ninguna desaparecen. */
export function filterDayGroups(groups: readonly DayGroup[], query: string): DayGroup[] {
  const needle = searchKey(query);
  return groups
    .map((group) => ({
      ...group,
      stops: group.stops.filter(({ stop }) => [stop.name, stop.title].some((text) => searchKey(text).includes(needle))),
    }))
    .filter((group) => group.stops.length > 0);
}

/**
 * "5 días · 14 paradas · 420 km en coche": el modo es el de más llegadas; sin
 * ninguna, no sale. Los kilómetros en coche se dicen aunque no sea el modo principal.
 * `brief` es para una sola línea: con «al menos» no caben también las paradas.
 */
export function tripSummary(
  trip: Pick<Trip, 'stops'>,
  distances: Readonly<Record<string, number>> = {},
  brief = false,
): string {
  const days = tripDayCount(trip);
  const stops = trip.stops.length;
  const counts = new Map<NonNullable<Stop['arrivalMode']>, number>();
  for (const { arrivalMode } of trip.stops) {
    if (arrivalMode !== undefined) counts.set(arrivalMode, (counts.get(arrivalMode) ?? 0) + 1);
  }
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const driving = drivingLabel(trip.stops, distances);
  return [
    days === 1 ? '1 día' : `${days} días`,
    ...(brief && driving?.startsWith(AT_LEAST) ? [] : [stops === 1 ? '1 parada' : `${stops} paradas`]),
    ...(main === undefined || (main === 'car' && driving !== undefined) ? [] : [travelModeLabel(main)]),
    ...(driving === undefined ? [] : [driving]),
  ].join(' · ');
}
