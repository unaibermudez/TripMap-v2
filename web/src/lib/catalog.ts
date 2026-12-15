import type { components } from '@/api/schema';
import { formatDays } from '@/lib/dates';

export type Catalog = components['schemas']['Catalog'];
export type CatalogEntry = components['schemas']['CatalogEntry'];

/** «11 días · 30 paradas · 6 capítulos», cada cifra con su plural. */
export function entryStats(entry: Pick<CatalogEntry, 'days' | 'stops' | 'chapters'>): string[] {
  const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  return [plural(entry.days, 'día', 'días'), plural(entry.stops, 'parada', 'paradas'), plural(entry.chapters, 'capítulo', 'capítulos')];
}

/** Cuándo fue: las fechas reales si el viaje las tiene y, si no (una plantilla), «Itinerario de 8 días». */
export function entryWhen(entry: Pick<CatalogEntry, 'startDate' | 'days'>): string {
  if (entry.startDate === null) return `Itinerario de ${entry.days} ${entry.days === 1 ? 'día' : 'días'}`;
  return formatDays(entry.startDate, 1, entry.days);
}

/** El viaje que abre la portada es el primero que llega: la API ya lo manda el más reciente primero. */
export function splitJourneys(catalog: Catalog): { featured: CatalogEntry | null; others: CatalogEntry[] } {
  const [featured = null, ...others] = catalog.journeys;
  return { featured, others };
}

export interface EntryCover {
  src: string;
  width: number;
  height: number;
  focus: string | null;
}

/** La foto de la tarjeta, o `null` si el viaje no tiene (la API la manda aplanada en cuatro campos). */
export function entryCover(entry: Pick<CatalogEntry, 'coverSrc' | 'coverWidth' | 'coverHeight' | 'coverFocus'>): EntryCover | null {
  if (entry.coverSrc === null || entry.coverWidth === null || entry.coverHeight === null) return null;
  return { src: entry.coverSrc, width: entry.coverWidth, height: entry.coverHeight, focus: entry.coverFocus };
}

/** `true` si no hay nada que enseñar. */
export const isEmpty = (catalog: Catalog): boolean => catalog.journeys.length === 0 && catalog.templates.length === 0;
