import { describe, expect, it } from 'vitest';
import type { Catalog, CatalogEntry } from '@/lib/catalog';
import { applyFilter, emptyFilterText, readFilter, writeFilter } from '@/lib/catalogFilter';

const journey = { id: 'j' } as CatalogEntry;
const template = { id: 't' } as CatalogEntry;
const catalog = { journeys: [journey], templates: [template] } as Catalog;

describe('readFilter', () => {
  it('lee tipo y, sin él o con un valor raro, vale «todos»', () => {
    expect(readFilter('?tipo=hechos')).toBe('hechos');
    expect(readFilter('?tipo=itinerarios')).toBe('itinerarios');
    expect(readFilter('')).toBe('todos');
    expect(readFilter('?tipo=otra')).toBe('todos');
    expect(readFilter('?tipo=')).toBe('todos');
    expect(readFilter(new URLSearchParams('tipo=hechos'))).toBe('hechos');
  });
});

describe('writeFilter', () => {
  it('escribe tipo, quita el parámetro con «todos» y conserva los demás', () => {
    expect(writeFilter('', 'hechos')).toBe('?tipo=hechos');
    expect(writeFilter('?tipo=hechos', 'itinerarios')).toBe('?tipo=itinerarios');
    expect(writeFilter('?tipo=hechos', 'todos')).toBe('');
    expect(writeFilter('?a=1&tipo=hechos', 'todos')).toBe('?a=1');
    expect(writeFilter('?a=1', 'itinerarios')).toBe('?a=1&tipo=itinerarios');
  });
});

describe('applyFilter', () => {
  it('deja pasar solo lo que toca', () => {
    expect(applyFilter(catalog, 'todos')).toEqual(catalog);
    expect(applyFilter(catalog, 'hechos')).toEqual({ journeys: [journey], templates: [] });
    expect(applyFilter(catalog, 'itinerarios')).toEqual({ journeys: [], templates: [template] });
  });
});

describe('emptyFilterText', () => {
  it('da un texto por filtro y ninguna raya larga', () => {
    expect(emptyFilterText('todos')).toBeNull();
    for (const f of ['hechos', 'itinerarios'] as const) {
      expect(emptyFilterText(f)).toMatch(/^Todavía no hay/);
      expect(emptyFilterText(f)).not.toContain('—');
    }
  });
});
