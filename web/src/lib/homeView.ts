
export type HomeView = 'map' | 'list';

const KEY = 'tripmap_home_view';

/** Sin almacenamiento, la elección dura lo que dure la página: «atrás» desde un viaje la encuentra. */
let memory: HomeView = 'map';

/** La última vista elegida; la primera vez, el mapa. */
export function readView(): HomeView {
  try {
    return localStorage.getItem(KEY) === 'list' ? 'list' : 'map';
  } catch {
    return memory;
  }
}

export function saveView(view: HomeView): void {
  memory = view;
  try {
    localStorage.setItem(KEY, view);
  } catch {
    // Ya queda en memoria.
  }
}

/** La web anterior guardaba en `?tipo=` un filtro del listado, que ya no existe. */
const OLD_FILTER_PARAM = 'tipo';

/** «Explorar» (`/#catalogo`) lleva al listado, diga lo que diga lo recordado; un enlace antiguo con filtro, también. */
export function asksForList(search: string, hash: string): boolean {
  return hash === '#catalogo' || new URLSearchParams(search).has(OLD_FILTER_PARAM);
}

/** La query sin ese filtro: si no, al pasar al mapa se volvería al listado. */
export function withoutOldFilter(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(OLD_FILTER_PARAM);
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}
