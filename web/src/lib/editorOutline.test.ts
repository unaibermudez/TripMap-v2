import { describe, expect, it } from 'vitest';
import { chapterExpanded, chapterSummary, isEmptyDraft, toggleChapter } from '@/lib/editorOutline';

const stop = (dayStart: number, dayEnd: number | null) => ({ dayStart, dayEnd }) as never;

describe('plegado de capítulos', () => {
  it('abierto por defecto, plegado tras plegarlo y de nuevo abierto al desplegarlo', () => {
    expect(chapterExpanded({}, 'a', false)).toBe(true);
    const folded = toggleChapter({}, 'a', true);
    expect(chapterExpanded(folded, 'a', false)).toBe(false);
    expect(chapterExpanded(toggleChapter(folded, 'a', false), 'a', false)).toBe(true);
  });

  it('con la parada seleccionada dentro nunca se ve plegado', () => {
    expect(chapterExpanded({ a: true }, 'a', true)).toBe(true);
  });

  it('plegar uno no toca los demás ni cambia el objeto original', () => {
    const before = { b: true } as const;
    expect(toggleChapter(before, 'a', true)).toEqual({ a: true, b: true });
    expect(before).toEqual({ b: true });
  });
});

describe('chapterSummary', () => {
  it('cuenta paradas y resume los días', () => {
    expect(chapterSummary({ stops: [] })).toBe('Sin paradas');
    expect(chapterSummary({ stops: [stop(2, null)] })).toBe('Día 2 · 1 parada');
    expect(chapterSummary({ stops: [stop(1, null), stop(2, 4)] })).toBe('Días 1 a 4 · 2 paradas');
  });
});

describe('isEmptyDraft', () => {
  it('solo sin capítulos', () => {
    expect(isEmptyDraft([])).toBe(true);
    expect(isEmptyDraft([{}])).toBe(false);
  });
});
