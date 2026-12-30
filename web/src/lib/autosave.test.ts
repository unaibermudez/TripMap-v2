import { expect, it } from 'vitest';
import { retryDelay } from '@/lib/autosave';

it('la espera entre reintentos se dobla hasta un minuto', () => {
  expect([1, 2, 3, 4, 5, 6, 20].map(retryDelay)).toEqual([2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000]);
});
