const MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

const LONG_MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

const LONG_WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const;

/** Desde el domingo, como `getUTCDay`. */
const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

/**
 * Las fechas del viaje son días de calendario, no instantes: se parten a mano
 * en vez de pasarlas por `Date`, que las interpretaría en UTC y las mostraría
 * corridas un día en cualquier huso al oeste de Greenwich.
 */
function parseIsoDate(iso: string): DateParts {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new Error(`"${iso}" no es una fecha ISO de la forma YYYY-MM-DD.`);
  }
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)),
    day: Number(iso.slice(8, 10)),
  };
}

function monthName(month: number): string {
  const name = MONTHS[month - 1];
  if (name === undefined) throw new Error(`El mes ${month} no existe.`);
  return name;
}

function dayAndMonth({ day, month }: DateParts): string {
  return `${day} ${monthName(month)}`;
}

function fullDate(parts: DateParts): string {
  return `${dayAndMonth(parts)} ${parts.year}`;
}

/** "10 ene": para etiquetas donde el año ya lo dice el contexto. */
export function formatShortDay(iso: string): string {
  return dayAndMonth(parseIsoDate(iso));
}

/** "Vie 1 may". El día de la semana sale en UTC puro, como `dayToIso`: sin husos. */
export function formatWeekDay(iso: string): string {
  const parts = parseIsoDate(iso);
  return `${WEEKDAYS[weekdayIndex(parts)]} ${dayAndMonth(parts)}`;
}

function weekdayIndex({ year, month, day }: DateParts): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * La fecha escrita entera, sin año: "Sábado 2 de mayo" o, con `end`, "Del 2 al
 * 4 de mayo" y "Del 30 de abril al 2 de mayo".
 */
export function formatWrittenDays(start: string, end?: string): string {
  const from = parseIsoDate(start);
  const written = ({ day, month }: DateParts) => `${day} de ${LONG_MONTHS[month - 1]}`;
  if (end === undefined || end === start) return `${LONG_WEEKDAYS[weekdayIndex(from)]} ${written(from)}`;

  const to = parseIsoDate(end);
  const first = from.month === to.month && from.year === to.year ? String(from.day) : written(from);
  return `Del ${first} al ${written(to)}`;
}

/**
 * Rango de fechas sin repetir lo que ya se ha dicho: "10–14 ene 2023",
 * "27 ene – 2 feb 2023", "10 ene 2023 – 5 abr 2024". Sin `end`, o con el mismo
 * día en los dos extremos, es una fecha suelta.
 */
export function formatDateRange(start: string, end?: string): string {
  const from = parseIsoDate(start);
  if (end === undefined || end === start) return fullDate(from);

  const to = parseIsoDate(end);
  if (from.year !== to.year) return `${fullDate(from)} – ${fullDate(to)}`;
  if (from.month !== to.month) return `${dayAndMonth(from)} – ${fullDate(to)}`;
  return `${from.day}–${to.day} ${monthName(to.month)} ${to.year}`;
}

/**
 * Como `formatDateRange`, pero sin año cuando los dos extremos caen en el
 * mismo: "29 abr – 1 may", "10–14 ene", "1 may".
 */
export function formatShortRange(start: string, end?: string): string {
  const from = parseIsoDate(start);
  if (end === undefined || end === start) return dayAndMonth(from);

  const to = parseIsoDate(end);
  if (from.year !== to.year) return `${fullDate(from)} – ${fullDate(to)}`;
  if (from.month !== to.month) return `${dayAndMonth(from)} – ${dayAndMonth(to)}`;
  return `${from.day}–${to.day} ${monthName(to.month)}`;
}

/** `startDate + (day - 1)`, en ISO. Aritmética en UTC puro: sin husos ni horario de verano. */
export function dayToIso(startDate: string, day: number): string {
  const { year, month, day: dom } = parseIsoDate(startDate);
  const date = new Date(Date.UTC(year, month - 1, dom + day - 1));
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
}

/** Cómo se escribe un rango de días: con año ("full") o sin él cuando es el mismo ("short"). */
export type DayRangeStyle = 'full' | 'short';

/** "Día 3" o "Días 3–5": lo que se muestra cuando el viaje no tiene fecha de inicio. */
function formatRelativeDays(dayStart: number, dayEnd?: number): string {
  if (dayEnd === undefined || dayEnd === dayStart) return `Día ${dayStart}`;
  return `Días ${dayStart}–${dayEnd}`;
}

/**
 * Los días de una parada o un capítulo. Con `startDate` son fechas reales
 * ("29 abr – 1 may"); sin ella, "Día 3" o "Días 3–5".
 */
export function formatDays(
  startDate: string | undefined,
  dayStart: number,
  dayEnd?: number,
  style: DayRangeStyle = 'full',
): string {
  if (startDate === undefined) return formatRelativeDays(dayStart, dayEnd);
  const start = dayToIso(startDate, dayStart);
  const end = dayEnd === undefined ? undefined : dayToIso(startDate, dayEnd);
  return style === 'short' ? formatShortRange(start, end) : formatDateRange(start, end);
}

/**
 * Del primer día al último del viaje. Se buscan los extremos en vez de mirar
 * la primera y la última parada por si los días no vienen en orden.
 */
export function tripDateRange(trip: {
  startDate?: string | undefined;
  stops: readonly { dayStart: number; dayEnd?: number | undefined }[];
}): string {
  let first: number | undefined;
  let last: number | undefined;
  for (const stop of trip.stops) {
    const stopEnd = stop.dayEnd ?? stop.dayStart;
    if (first === undefined || stop.dayStart < first) first = stop.dayStart;
    if (last === undefined || stopEnd > last) last = stopEnd;
  }
  if (first === undefined || last === undefined) throw new Error('El viaje no tiene paradas.');
  return formatDays(trip.startDate, first, last);
}

/** Cuántos días dura el viaje, contando el primero y el último. */
export function tripDayCount(trip: {
  stops: readonly { dayStart: number; dayEnd?: number | undefined }[];
}): number {
  let first = Infinity;
  let last = -Infinity;
  for (const stop of trip.stops) {
    first = Math.min(first, stop.dayStart);
    last = Math.max(last, stop.dayEnd ?? stop.dayStart);
  }
  return trip.stops.length === 0 ? 0 : last - first + 1;
}
