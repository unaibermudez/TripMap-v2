import { describe, expect, it } from 'vitest';
import { DEFAULT_CHAPTER_TITLE, isUndivided } from '@/lib/defaultChapter';

describe('isUndivided', () => {
  it('solo con un capítulo sin título propio ni subtítulo', () => {
    const chapter = { title: DEFAULT_CHAPTER_TITLE, subtitle: null };
    expect(isUndivided([chapter])).toBe(true);
    expect(isUndivided([{ title: DEFAULT_CHAPTER_TITLE }])).toBe(true);
    expect(isUndivided([{ ...chapter, subtitle: 'Costa' }])).toBe(false);
    expect(isUndivided([{ ...chapter, title: 'Norte' }])).toBe(false);
    expect(isUndivided([chapter, chapter])).toBe(false);
    expect(isUndivided([])).toBe(false);
  });
});
