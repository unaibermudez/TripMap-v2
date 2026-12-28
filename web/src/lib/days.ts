/** El viaje por días, para las fichas, la lista y la búsqueda del visor en móvil. */
import { formatDays, tripDayCount } from '@/lib/dates';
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
  /** Las fechas reales del grupo ("2–3 may"), si el viaje tiene fecha de inicio. */
  dates: string | undefined;
  /** El capítulo, o los capítulos si el día cae a caballo entre dos. */
  chapters: string;
  stops: DayStop[];
}

/** Las paradas agrupadas por el día en que empiezan, en el orden del viaje. */
export function dayGroups(trip: Pick<Trip, 'stops' | 'chapters' | 'startDate'>): DayGroup[] {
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
      dates: trip.startDate === undefined ? undefined : formatDays(trip.startDate, day, end, 'short'),
      chapters: trip.chapters
        .filter((chapter) => ids.has(chapter.id))
        .map((chapter) => chapter.title)
        .join(' · '),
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

/** "5 días · 14 paradas · en coche": el modo es el de más llegadas; sin ninguna, no sale. */
export function tripSummary(trip: Pick<Trip, 'stops'>): string {
  const days = tripDayCount(trip);
  const stops = trip.stops.length;
  const counts = new Map<NonNullable<Stop['arrivalMode']>, number>();
  for (const { arrivalMode } of trip.stops) {
    if (arrivalMode !== undefined) counts.set(arrivalMode, (counts.get(arrivalMode) ?? 0) + 1);
  }
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return [
    days === 1 ? '1 día' : `${days} días`,
    stops === 1 ? '1 parada' : `${stops} paradas`,
    ...(main === undefined ? [] : [travelModeLabel(main)]),
  ].join(' · ');
}
