import { describe, expect, it } from 'vitest';
import { easeInOutCubic } from '@/lib/arrival';

describe('easeInOutCubic', () => {
  it('va de 0 a 1, pasa por la mitad y no se sale por los extremos', () => {
    expect([0, 0.5, 1].map(easeInOutCubic)).toEqual([0, 0.5, 1]);
    expect(easeInOutCubic(0.25)).toBeLessThan(0.25);
    expect(easeInOutCubic(0.75)).toBeGreaterThan(0.75);
    expect([-1, 2].map(easeInOutCubic)).toEqual([0, 1]);
  });
});
