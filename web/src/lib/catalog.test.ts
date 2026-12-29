import { describe, expect, it } from 'vitest';
import { entryCover, entryStats, type CatalogEntry } from '@/lib/catalog';

function entry(overrides: Partial<CatalogEntry>): CatalogEntry {
  return { id: 'e', slug: 'e', title: 'E', description: null, startDate: null, days: 8, stops: 22, chapters: 4, trace: [], route: [], coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, ...overrides };
}

describe('entryStats', () => {
  it('pone el plural de cada cifra', () => {
    expect(entryStats(entry({ days: 11, stops: 30, chapters: 6 }))).toEqual(['11 días', '30 paradas', '6 capítulos']);
    expect(entryStats(entry({ days: 1, stops: 1, chapters: 1 }))).toEqual(['1 día', '1 parada', '1 capítulo']);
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
