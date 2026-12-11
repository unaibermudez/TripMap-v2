import { formatDays } from '@/lib/dates';
import { formatIndex } from '@/lib/format';
import type { Photo, Stop, Trip } from '@/lib/schema';
import type { ChapterSegment } from '@/lib/timeline';

/**
 * Los textos de la tarjeta de la parada, la hoja de móvil y la vista general.
 * Solo componen lo que ya formatean `dates` y `format`.
 */

/** "Cráter Kerið · 30 abr": la cabecera de la parada en la hoja de móvil. */
export function stopEyebrow(
  startDate: string | undefined,
  stop: Pick<Stop, 'name' | 'dayStart' | 'dayEnd'>,
): string {
  return `${stop.name} · ${formatDays(startDate, stop.dayStart, stop.dayEnd, 'short')}`;
}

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

