import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { itineraryApi } from '@/api/itinerary';
import { tripApi } from '@/api/trip';
import { SAVE_TIMEOUT_MS } from '@/lib/itinerarySave';

vi.mock('@/api/client', () => ({ api: { PUT: vi.fn(), PATCH: vi.fn(), GET: vi.fn() } }));

/** Un servidor que no contesta nunca: solo la señal corta la petición. */
const silent = (_path: string, init?: { signal?: AbortSignal }) =>
  new Promise<never>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));

beforeEach(() => {
  vi.useFakeTimers();
  // `AbortSignal.timeout` no usa el reloj que se puede falsear.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('timeout')), ms);
    return controller.signal;
  });
  vi.mocked(api.PUT).mockImplementation(silent as never);
  vi.mocked(api.PATCH).mockImplementation(silent as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('el tiempo límite del guardado', () => {
  it.each([
    ['PUT', () => itineraryApi('t').put({ chapters: [] }, '"v1"')],
    ['PATCH', () => tripApi('t').patch({ title: 'x' }, '"v1"')],
  ])('el %s sin respuesta falla a los quince segundos', async (_method, send) => {
    const failed = vi.fn();
    void send().catch(failed);
    await vi.advanceTimersByTimeAsync(SAVE_TIMEOUT_MS - 1);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toHaveBeenCalledOnce();
  });
});
