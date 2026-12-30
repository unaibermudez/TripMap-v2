import type { components } from '@/api/schema';
import { formatDays } from '@/lib/dates';

export type Catalog = components['schemas']['Catalog'];
export type CatalogEntry = components['schemas']['CatalogEntry'];

/** Lo que pinta una tarjeta: una entrada del catálogo o un viaje público, que no trae capítulos ni recorrido. */
export type CardEntry = Pick<CatalogEntry, 'slug' | 'title' | 'startDate' | 'days' | 'stops' | 'coverSrc' | 'coverWidth' | 'coverHeight' | 'coverFocus' | 'trace'> & {
  chapters?: number;
  route?: number[][];
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** «11 días · 30 paradas · 6 capítulos», cada cifra con su plural; los capítulos, si se saben y hay más de uno. */
export function entryStats(entry: Pick<CardEntry, 'days' | 'stops' | 'chapters'>): string[] {
  const stats = [plural(entry.days, 'día', 'días'), plural(entry.stops, 'parada', 'paradas')];
  return entry.chapters === undefined || entry.chapters < 2 ? stats : [...stats, `${entry.chapters} capítulos`];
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
