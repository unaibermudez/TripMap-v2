import { describe, expect, it } from 'vitest';
import { entryCover, entryStats, entryWhen, isEmpty, splitJourneys, type Catalog, type CatalogEntry } from '@/lib/catalog';

function entry(overrides: Partial<CatalogEntry>): CatalogEntry {
  return { id: 'e', slug: 'e', title: 'E', description: null, startDate: null, days: 8, stops: 22, chapters: 4, trace: [], coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, ...overrides };
}

describe('entryStats', () => {
  it('pone el plural de cada cifra', () => {
    expect(entryStats(entry({ days: 11, stops: 30, chapters: 6 }))).toEqual(['11 días', '30 paradas', '6 capítulos']);
    expect(entryStats(entry({ days: 1, stops: 1, chapters: 1 }))).toEqual(['1 día', '1 parada', '1 capítulo']);
  });
});

describe('entryWhen', () => {
  it('una plantilla dice cuántos días dura', () => {
    expect(entryWhen(entry({ startDate: null, days: 8 }))).toBe('Itinerario de 8 días');
    expect(entryWhen(entry({ startDate: null, days: 1 }))).toBe('Itinerario de 1 día');
  });

  it('un viaje hecho dice sus fechas', () => {
    expect(entryWhen(entry({ startDate: '2026-04-29', days: 11 }))).toMatch(/29 abr.*9 may/);
  });
});

describe('splitJourneys', () => {
  it('abre con el primero y deja el resto', () => {
    const catalog: Catalog = { journeys: [entry({ slug: 'a' }), entry({ slug: 'b' })], templates: [] };
    const { featured, others } = splitJourneys(catalog);
    expect(featured?.slug).toBe('a');
    expect(others.map((item) => item.slug)).toEqual(['b']);
  });

  it('sin viajes hechos no hay destacado', () => {
    expect(splitJourneys({ journeys: [], templates: [entry({})] })).toEqual({ featured: null, others: [] });
  });
});

describe('isEmpty', () => {
  it('solo es vacío sin viajes ni plantillas', () => {
    expect(isEmpty({ journeys: [], templates: [] })).toBe(true);
    expect(isEmpty({ journeys: [], templates: [entry({})] })).toBe(false);
  });
});

describe('entryCover', () => {
  it('junta los cuatro campos en una foto', () => {
    expect(entryCover(entry({ coverSrc: '/photos/a.jpg', coverWidth: 1600, coverHeight: 900, coverFocus: '50% 40%' }))).toEqual({
      src: '/photos/a.jpg',
      width: 1600,
      height: 900,
      focus: '50% 40%',
    });
  });

  it('sin foto no hay portada de foto', () => {
    expect(entryCover(entry({}))).toBeNull();
  });
});
