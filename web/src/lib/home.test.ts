import { describe, expect, it } from 'vitest';
import { catalogView, homeTrips, pickTrip } from '@/lib/home';
import type { Catalog, CatalogEntry } from '@/lib/catalog';

const entry = { id: 'x' } as CatalogEntry;

describe('catalogView', () => {
  it('distingue error, vacío y con viajes', () => {
    expect(catalogView(null)).toBe('error');
    expect(catalogView({ journeys: [], templates: [] } as Catalog)).toBe('empty');
    expect(catalogView({ journeys: [], templates: [entry] } as Catalog)).toBe('ready');
    expect(catalogView({ journeys: [entry], templates: [] } as Catalog)).toBe('ready');
  });
});

describe('homeTrips y pickTrip', () => {
  const journey = { slug: 'islandia' } as CatalogEntry;
  const template = { slug: 'dolomitas' } as CatalogEntry;
  const trips = homeTrips({ journeys: [journey], templates: [template] } as Catalog);

  it('pone los viajes hechos antes que los itinerarios', () => {
    expect(trips.map((t) => [t.entry.slug, t.kind])).toEqual([['islandia', 'journey'], ['dolomitas', 'template']]);
    expect(homeTrips(null)).toEqual([]);
  });
  it('sin elección o con una que el filtro deja fuera, enseña el primero', () => {
    expect(pickTrip(trips, null)?.entry.slug).toBe('islandia');
    expect(pickTrip(trips, 'dolomitas')?.entry.slug).toBe('dolomitas');
    expect(pickTrip(trips, 'otro')?.entry.slug).toBe('islandia');
    expect(pickTrip([], 'islandia')).toBeNull();
  });
});
