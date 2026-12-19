import type { Catalog, CatalogEntry } from '@/lib/catalog';

export type CatalogView = 'error' | 'empty' | 'ready';

/** Qué pinta la sección del catálogo: el error (no se pudo leer), el vacío o las tarjetas. */
export function catalogView(catalog: Catalog | null): CatalogView {
  if (catalog === null) return 'error';
  return catalog.journeys.length + catalog.templates.length === 0 ? 'empty' : 'ready';
}

export interface HeroAction {
  label: string;
  /** `true` si lleva a un viaje del visor; `false` si baja al catálogo de la propia portada. */
  toTrip: boolean;
  to: string;
}

/** El botón principal del hero: abre el primer viaje hecho o, sin él, baja a los itinerarios. */
export function heroAction(featured: Pick<CatalogEntry, 'slug' | 'title'> | null): HeroAction {
  if (featured === null) return { label: 'Ver los itinerarios', toTrip: false, to: '#catalogo' };
  return { label: `Abrir ${featured.title}`, toTrip: true, to: `/t/${featured.slug}` };
}
