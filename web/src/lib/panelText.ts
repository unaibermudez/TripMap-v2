import {
  dayToIso,
  formatDays,
  formatShortDay,
  formatShortRange,
  formatWeekDay,
  formatWrittenDays,
  tripDateRange,
  tripDayCount,
} from '@/lib/dates';
import { formatDistance } from '@/lib/distances';
import type { Photo, Stop, Trip } from '@/lib/schema';
import type { ChapterSegment } from '@/lib/chapterSegments';
import { travelModeHeading, travelModeLabel } from '@/lib/travel';

/**
 * Los textos del panel, las hojas de móvil, la galería y la vista general.
 * Solo componen lo que ya formatean `dates`, `distances` y `travel`.
 */

interface StepTarget {
  /** El nombre de la parada vecina o, en los extremos, el del principio o el fin. */
  name: string;
  /** `false` en los extremos del viaje, donde el botón queda desactivado. */
  exists: boolean;
}

/** A dónde llevan «Anterior» y «Siguiente» desde la parada `index`. */
export function stepTargets(
  trip: Pick<Trip, 'stops'>,
  index: number,
): { previous: StepTarget; next: StepTarget } {
  const previous = trip.stops[index - 1];
  const next = trip.stops[index + 1];
  return {
    previous: { name: previous?.name ?? 'Inicio del viaje', exists: previous !== undefined },
    next: { name: next?.name ?? 'Fin del viaje', exists: next !== undefined },
  };
}

/**
 * El nombre de una miniatura: qué foto abre y, si lo tiene, su pie. "Ver foto 3"
 * en la tira del relato; "Foto 3" en la galería, que ya está viendo fotos.
 */
export function photoLabel(
  prefix: 'Ver foto' | 'Foto',
  index: number,
  photo: Pick<Photo, 'caption'>,
): string {
  const number = `${prefix} ${index + 1}`;
  return photo.caption ? `${number}: ${photo.caption}` : number;
}

/** "Fotos de Þingvellir": el nombre de la galería a pantalla completa. */
export function galleryLabel(stopName: string): string {
  return `Fotos de ${stopName}`;
}

/** "Ubicación de Þingvellir en el mapa": el nombre del minimapa de la galería. */
export function minimapLabel(stopName: string): string {
  return `Ubicación de ${stopName} en el mapa`;
}

/** "Foto 3 de 6": el contador de la cabecera de la galería. */
export function galleryCounter(index: number, total: number): string {
  return `Foto ${index + 1} de ${total}`;
}

/**
 * El texto alternativo de una foto. Con pie va vacío: la describe el
 * `figcaption` y, si no, el lector de pantalla lo leería dos veces.
 */
export function photoAlt(photo: Pick<Photo, 'caption'>, stopName: string): string {
  return photo.caption ? '' : `Foto de ${stopName}`;
}

/** Las cifras del viaje: días, paradas y, si hay más de uno, capítulos. */
export function introStats(
  trip: Pick<Trip, 'stops' | 'chapters'>,
): { value: number; label: string }[] {
  const plural = (value: number, one: string, many: string) => ({
    value,
    label: value === 1 ? one : many,
  });
  return [
    plural(tripDayCount(trip), 'día', 'días'),
    plural(trip.stops.length, 'parada', 'paradas'),
    ...(trip.chapters.length < 2 ? [] : [{ value: trip.chapters.length, label: 'capítulos' }]),
  ];
}

/** "Empieza el capítulo 4 de 6": la cabecera de la primera parada de un capítulo. */
export function chapterStartLabel(number: number, count: number): string {
  return `Empieza el capítulo ${number} de ${count}`;
}

/** "3–5 may · 6 paradas" (o "Días 3–5 · 6 paradas"): fechas y tamaño de un capítulo, en palabras. */
export function chapterDetail(startDate: string | undefined, { chapter, stopCount }: ChapterSegment): string {
  const stops = stopCount === 1 ? '1 parada' : `${stopCount} paradas`;
  return `${formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')} · ${stops}`;
}

/**
 * El cierre del viaje: "30 paradas en 11 días", "6 capítulos" y "29 abr – 9 may
 * 2026". Con un solo capítulo o sin fecha de inicio, lo que no hay se calla.
 */
export function endSummary(trip: Pick<Trip, 'stops' | 'chapters' | 'startDate'>): {
  title: string;
  chapters: string | undefined;
  dates: string | undefined;
} {
  const [days, stops, chapters] = introStats(trip);
  return {
    title: `${stops?.value} ${stops?.label} en ${days?.value} ${days?.label}`,
    chapters: chapters === undefined ? undefined : `${chapters.value} ${chapters.label}`,
    dates: trip.startDate === undefined ? undefined : tripDateRange(trip),
  };
}

/**
 * Cuándo es una parada, en la tarjeta, la hoja y el panel: "Vie 1 may" (o
 * "1–2 may" si se queda) con fecha de inicio; sin ella, "Día 3". El año se calla
 * siempre: ya lo dice la ficha del viaje y aquí no cabe.
 */
export function stopDayLabel(startDate: string | undefined, { dayStart, dayEnd }: Pick<Stop, 'dayStart' | 'dayEnd'>): string {
  if (startDate === undefined) return formatDays(undefined, dayStart, dayEnd);
  const start = dayToIso(startDate, dayStart);
  if (dayEnd === undefined || dayEnd === dayStart) return formatWeekDay(start);
  const end = dayToIso(startDate, dayEnd);
  return start.slice(0, 4) === end.slice(0, 4)
    ? formatShortRange(start, end)
    : `${formatShortDay(start)} – ${formatShortDay(end)}`;
}

/** "Vie 1 may · 3 de 14": la primera línea de la tarjeta de móvil. */
export function cardEyebrow(
  startDate: string | undefined,
  stop: Pick<Stop, 'dayStart' | 'dayEnd'>,
  index: number,
  total: number,
): string {
  return `${stopDayLabel(startDate, stop)} · ${index + 1} de ${total}`;
}

/**
 * La fecha de una parada escrita entera, bajo su nombre en la hoja y en el
 * panel. Sin fecha de inicio no hay fecha que escribir.
 */
export function writtenStopDate(
  startDate: string | undefined,
  { dayStart, dayEnd }: Pick<Stop, 'dayStart' | 'dayEnd'>,
): string | undefined {
  if (startDate === undefined) return undefined;
  const end = dayEnd === undefined ? undefined : dayToIso(startDate, dayEnd);
  return formatWrittenDays(dayToIso(startDate, dayStart), end);
}

/** "Día 4, parada 15 de 30": la línea que va debajo de la fecha escrita. */
export function stopPosition(
  { dayStart, dayEnd }: Pick<Stop, 'dayStart' | 'dayEnd'>,
  index: number,
  total: number,
): string {
  return `${formatDays(undefined, dayStart, dayEnd)}, parada ${index + 1} de ${total}`;
}

/**
 * "54 km en coche desde Glaciar Svínafellsjökull" o, sin distancia, "En barco
 * desde …". Vacío en la primera parada y cuando no se sabe cómo se llegó.
 */
export function fromPrevious(
  previous: Pick<Stop, 'name'> | undefined,
  mode: Stop['arrivalMode'],
  meters: number | undefined,
): string {
  if (previous === undefined || mode === undefined) return '';
  const leg = meters === undefined ? travelModeHeading(mode) : `${formatDistance(meters)} ${travelModeLabel(mode)}`;
  return `${leg} desde ${previous.name}`;
}

/**
 * Cómo se llega a la parada en móvil: "17 km en coche" o, sin distancia, "En
 * coche". La primera no tiene llegada.
 */
export function arrivalSummary(
  index: number,
  mode: Stop['arrivalMode'],
  meters: number | undefined,
): string {
  if (mode === undefined) return index === 0 ? 'Aquí empieza el viaje' : '';
  return meters === undefined ? travelModeHeading(mode) : `${formatDistance(meters)} ${travelModeLabel(mode)}`;
}
