import { describe, expect, it } from 'vitest';
import { retryHint } from '@/lib/retryHint';

describe('retryHint', () => {
  it('repite los fallos pasajeros y no los rechazos', () => {
    for (const status of [409, 429, 500, 503]) expect(retryHint(status, null)).toEqual({ afterMs: null });
    for (const status of [400, 403, 413, 422]) expect(retryHint(status, null)).toBeUndefined();
  });

  it('lee Retry-After en segundos y como fecha', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(retryHint(429, '30', now)).toEqual({ afterMs: 30_000 });
    expect(retryHint(429, 'Thu, 01 Jan 2026 00:01:00 GMT', now)).toEqual({ afterMs: 60_000 });
    expect(retryHint(429, 'luego', now)).toEqual({ afterMs: null });
  });
});
