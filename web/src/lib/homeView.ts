import { FILTER_PARAM } from '@/lib/catalogFilter';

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

/** «Explorar» (`/#catalogo`) y los enlaces con filtro llevan al listado, diga lo que diga lo recordado. */
export function asksForList(search: string, hash: string): boolean {
  return hash === '#catalogo' || new URLSearchParams(search).has(FILTER_PARAM);
}
