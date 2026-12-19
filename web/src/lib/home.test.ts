import { describe, expect, it } from 'vitest';
import { catalogView, heroAction } from '@/lib/home';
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

describe('heroAction', () => {
  it('abre el primer viaje hecho', () => {
    expect(heroAction({ slug: 'islandia-2026', title: 'Islandia 2026' })).toEqual({ label: 'Abrir Islandia 2026', toTrip: true, to: '/t/islandia-2026' });
  });
  it('sin viajes hechos baja al catálogo', () => {
    expect(heroAction(null)).toEqual({ label: 'Ver los itinerarios', toTrip: false, to: '#catalogo' });
  });
});
