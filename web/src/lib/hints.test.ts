import { describe, expect, it } from 'vitest';
import { parseSeenHints, serializeSeenHints } from '@/lib/hints';

describe('parseSeenHints', () => {
  it('sin nada guardado no hay ninguna vista', () => {
    expect(parseSeenHints(null)).toEqual([]);
  });

  it('lee lo que escribe serializeSeenHints', () => {
    expect(parseSeenHints(serializeSeenHints(['swipe', 'swipe']))).toEqual(['swipe']);
  });

  it('ignora lo roto y lo desconocido', () => {
    expect(parseSeenHints('no es json')).toEqual([]);
    expect(parseSeenHints('{"a":1}')).toEqual([]);
    expect(parseSeenHints('["swipe", "otra", 3]')).toEqual(['swipe']);
    expect(parseSeenHints('["keys", "swipe"]')).toEqual(['swipe']);
  });
});
