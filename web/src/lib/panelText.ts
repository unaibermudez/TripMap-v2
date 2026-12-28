import { formatDays, tripDateRange, tripDayCount } from '@/lib/dates';
import { formatDistance } from '@/lib/distances';
import { formatIndex } from '@/lib/format';
import type { Photo, Stop, Trip } from '@/lib/schema';
import type { ChapterSegment } from '@/lib/timeline';
import { travelModeHeading, travelModeLabel } from '@/lib/travel';

/**
 * Los textos de la tarjeta de la parada, la hoja de móvil y la vista general.
 * Solo componen lo que ya formatean `dates` y `format`.
 */

/** "Parada 04 / 09": el contador de la tarjeta de escritorio. */
export function stopCounter(index: number, total: number): string {
  return `Parada ${formatIndex(index, total)}`;
}

/** "Círculo Dorado · 04 / 09": la ficha de la vista general. */
export function chipEyebrow(chapterTitle: string, index: number, total: number): string {
  return `${chapterTitle} · ${formatIndex(index, total)}`;
}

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

/** "29 abr – 1 may · 6" (o "Días 1–3 · 6"): las fechas del capítulo y cuántas paradas tiene. */
export function legendDetail(
  startDate: string | undefined,
  { chapter, stopCount }: ChapterSegment,
): string {
  return `${formatDays(startDate, chapter.dayStart, chapter.dayEnd, 'short')} · ${stopCount}`;
}

/** Las cifras de la portada: días, paradas y capítulos, en singular o plural. */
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
    plural(trip.chapters.length, 'capítulo', 'capítulos'),
  ];
}

/** "Cap. 3 de 6 · Glaciares del sureste": la línea de arriba de la tarjeta. */
export function chapterEyebrow(number: number, count: number, title: string): string {
  return `Cap. ${number} de ${count} · ${title}`;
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

/** Cuánto del viaje se lleva recorrido al estar en la parada `index`, de 0 a 1. */
export function tripProgress(index: number, total: number): number {
  return total <= 0 ? 0 : Math.min(1, Math.max(0, (index + 1) / total));
}

/** El cierre del viaje: "30 paradas en 11 días" y "6 capítulos · 29 abr – 9 may 2026". */
export function endSummary(trip: Pick<Trip, 'stops' | 'chapters' | 'startDate'>): {
  title: string;
  detail: string;
} {
  const [days, stops, chapters] = introStats(trip);
  return {
    title: `${stops?.value} ${stops?.label} en ${days?.value} ${days?.label}`,
    detail: `${chapters?.value} ${chapters?.label} · ${tripDateRange(trip)}`,
  };
}

/** "Día 2 · 3 de 14": la primera línea de la tarjeta de móvil. */
export function cardEyebrow(stop: Pick<Stop, 'dayStart' | 'dayEnd'>, index: number, total: number): string {
  return `${formatDays(undefined, stop.dayStart, stop.dayEnd)} · ${index + 1} de ${total}`;
}

/** "Día 2 · parada 3 de 14": bajo el nombre, en la hoja de móvil. */
export function sheetEyebrow(stop: Pick<Stop, 'dayStart' | 'dayEnd'>, index: number, total: number): string {
  return `${formatDays(undefined, stop.dayStart, stop.dayEnd)} · parada ${index + 1} de ${total}`;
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
