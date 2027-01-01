import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { itineraryApi } from '@/api/itinerary';
import { tripApi } from '@/api/trip';
import { IDLE_MS } from '@/lib/autosave';
import { last, savingStore } from '@/lib/editorStore.fixtures';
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
  vi.mocked(api.GET).mockImplementation(silent as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('el tiempo límite del guardado', () => {
  it.each([
    ['PUT', () => itineraryApi('t').put({ chapters: [] }, '"v1"')],
    ['PATCH', () => tripApi('t').patch({ title: 'x' }, '"v1"')],
    ['GET del viaje', () => tripApi('t').load()],
  ])('el %s sin respuesta falla a los quince segundos', async (_method, send) => {
    const failed = vi.fn();
    void send().catch(failed);
    await vi.advanceTimersByTimeAsync(SAVE_TIMEOUT_MS - 1);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toHaveBeenCalledOnce();
  });

  it('si la relectura de la retirada no contesta, lo pendiente se guarda pasado el plazo', async () => {
    const { store, services, puts } = savingStore();
    services.trip.load = tripApi('t').load;
    store.getState().updateStop('c', { name: 'Vik' });
    const checked = vi.fn();
    void store.getState().checkWithdrawal().then(checked);
    await vi.advanceTimersByTimeAsync(SAVE_TIMEOUT_MS - 1);
    expect(checked).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1 + IDLE_MS);
    expect(checked).toHaveBeenCalledOnce();
    expect(last(puts)).toMatchObject({ version: '"v1"', body: { chapters: [{}, { stops: [{ name: 'Vik' }, {}] }] } });
  });
});
