import type { Catalog, CatalogEntry } from '@/lib/catalog';

export type CatalogView = 'error' | 'empty' | 'ready';

/** Qué pinta la sección del catálogo: el error (no se pudo leer), el vacío o las tarjetas. */
export function catalogView(catalog: Catalog | null): CatalogView {
  if (catalog === null) return 'error';
  return catalog.journeys.length + catalog.templates.length === 0 ? 'empty' : 'ready';
}

export interface HomeTrip {
  entry: CatalogEntry;
  kind: 'journey' | 'template';
}

/** Los viajes de la portada en el orden del catálogo: primero los hechos y después los itinerarios. */
export function homeTrips(catalog: Catalog | null): HomeTrip[] {
  if (catalog === null) return [];
  return [
    ...catalog.journeys.map((entry) => ({ entry, kind: 'journey' as const })),
    ...catalog.templates.map((entry) => ({ entry, kind: 'template' as const })),
  ];
}

/** El viaje que se enseña en el mapa: el elegido si el filtro lo deja ver y, si no, el primero. */
export function pickTrip(trips: readonly HomeTrip[], slug: string | null): HomeTrip | null {
  return trips.find((trip) => trip.entry.slug === slug) ?? trips[0] ?? null;
}
