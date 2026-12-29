import type { PublicTrip } from '@/lib/publicTrips';

export type CatalogFilter = 'todos' | 'hechos' | 'itinerarios';

/** Nombre del parámetro de la URL; sin él (o con un valor desconocido) el filtro es «Todos». */
export const FILTER_PARAM = 'tipo';

export const FILTERS: readonly { id: CatalogFilter; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'hechos', label: 'Viajes hechos' },
  { id: 'itinerarios', label: 'Itinerarios' },
];

/** El filtro que dice la URL (`?tipo=hechos`); cualquier otra cosa vale «Todos». */
export function readFilter(search: string | URLSearchParams): CatalogFilter {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const value = params.get(FILTER_PARAM);
  return value === 'hechos' || value === 'itinerarios' ? value : 'todos';
}

/** La query para un filtro, conservando los demás parámetros; «Todos» quita `tipo`. Devuelve '' o '?...'. */
export function writeFilter(search: string | URLSearchParams, filter: CatalogFilter): string {
  const params = new URLSearchParams(typeof search === 'string' ? search : search.toString());
  if (filter === 'todos') params.delete(FILTER_PARAM);
  else params.set(FILTER_PARAM, filter);
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Los viajes que deja pasar el filtro. */
export function applyFilter<T extends Pick<PublicTrip, 'kind'>>(trips: readonly T[], filter: CatalogFilter): T[] {
  const kind = filter === 'hechos' ? 'JOURNEY' : filter === 'itinerarios' ? 'TEMPLATE' : null;
  return trips.filter((trip) => kind === null || trip.kind === kind);
}

/** Texto del estado vacío de un filtro sin entradas, o `null` si no aplica (con «Todos» lo cubre el vacío de la portada). */
export function emptyFilterText(filter: CatalogFilter): string | null {
  if (filter === 'hechos') return 'Todavía no hay viajes hechos publicados.';
  if (filter === 'itinerarios') return 'Todavía no hay itinerarios publicados.';
  return null;
}

/** `true` si de una URL a otra cambia únicamente el parámetro `tipo` (misma ruta, mismo hash y mismos demás parámetros). */
export function onlyFilterChanged(current: URL, next: URL): boolean {
  if (current.pathname !== next.pathname || current.hash !== next.hash) return false;
  const rest = (url: URL): string => {
    const params = new URLSearchParams(url.search);
    params.delete(FILTER_PARAM);
    return params.toString();
  };
  return rest(current) === rest(next) && current.searchParams.get(FILTER_PARAM) !== next.searchParams.get(FILTER_PARAM);
}
