import { describe, expect, it, vi } from 'vitest';
import { createNewTripStore, DEFAULT_TRIP_TITLE, findOrCreateTrip, isUntouched, type NewTripApi, newTripTarget, wantsSearchFocus } from '@/lib/newTrip';
import { NETWORK_ERROR } from '@/lib/itinerarySave';

const untouched = (id: string) => ({ id, title: DEFAULT_TRIP_TITLE, stopCount: 0, version: 0 });
const used = (id: string) => ({ id, title: 'Islandia', stopCount: 3, version: 2 });

/** Una lista paginada de dos en dos. */
function fakeApi(trips: ReturnType<typeof used>[] = []) {
  return {
    list: vi.fn<NewTripApi['list']>(async (page) => ({ kind: 'ok', items: trips.slice(page * 2, page * 2 + 2), totalItems: trips.length, size: 2 })),
    create: vi.fn<NewTripApi['create']>(async () => ({ kind: 'ok', id: 'nuevo' })),
  };
}

describe('isUntouched', () => {
  it('solo si tiene el título por defecto, ninguna parada y la versión inicial', () => {
    expect(isUntouched(untouched('a'))).toBe(true);
    expect(isUntouched({ ...untouched('a'), title: 'Islandia' })).toBe(false);
    expect(isUntouched({ ...untouched('a'), stopCount: 1 })).toBe(false);
    // Se ha tocado algo aunque se haya vuelto a dejar como estaba.
    expect(isUntouched({ ...untouched('a'), version: 1 })).toBe(false);
  });
});

describe('findOrCreateTrip', () => {
  it('sin ninguno sin estrenar crea uno, con el título por defecto', async () => {
    const api = fakeApi([used('a')]);
    await expect(findOrCreateTrip(api)).resolves.toEqual({ kind: 'ok', id: 'nuevo' });
    expect(api.create).toHaveBeenCalledExactlyOnceWith(DEFAULT_TRIP_TITLE);
  });

  it('abre el que haya sin estrenar, también si está en otra página', async () => {
    const api = fakeApi([used('a'), used('b'), used('c'), untouched('d')]);
    await expect(findOrCreateTrip(api)).resolves.toEqual({ kind: 'ok', id: 'd' });
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('sin poder leer la lista no crea, para no dejar dos', async () => {
    const api = fakeApi();
    api.list.mockResolvedValueOnce({ kind: 'failed', message: 'x' });
    await expect(findOrCreateTrip(api)).resolves.toEqual({ kind: 'failed', message: 'x' });
    api.list.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(findOrCreateTrip(api)).resolves.toEqual({ kind: 'failed', message: NETWORK_ERROR });
    expect(api.create).not.toHaveBeenCalled();
  });
});

describe('createNewTripStore', () => {
  it('dos pulsaciones seguidas crean un solo viaje', async () => {
    const api = fakeApi();
    const store = createNewTripStore(api);
    const first = store.getState().open('page');
    const second = store.getState().open('header');
    expect(store.getState().busy).toBe(true);
    await expect(Promise.all([first, second])).resolves.toEqual(['nuevo', 'nuevo']);
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(store.getState().busy).toBe(false);
  });

  it('un fallo se guarda con desde dónde se pulsó, y se quita al reintentar', async () => {
    const api = fakeApi();
    api.create.mockResolvedValueOnce({ kind: 'failed', message: 'Has alcanzado el máximo de 20 viajes.' });
    const store = createNewTripStore(api);
    await expect(store.getState().open('header')).resolves.toBeNull();
    expect(store.getState().failure).toEqual({ message: 'Has alcanzado el máximo de 20 viajes.', origin: 'header' });
    await expect(store.getState().open('page')).resolves.toBe('nuevo');
    expect(store.getState().failure).toBeNull();
  });
});

describe('newTripTarget', () => {
  it('pide el foco en el buscador solo si ya se está dentro de ese viaje', () => {
    expect(newTripTarget('t1', '/mis-viajes/t1/ver')).toEqual({ to: '/mis-viajes/t1/editar', state: { focusSearch: true } });
    expect(newTripTarget('t1', '/mis-viajes/t12/ver')).toEqual({ to: '/mis-viajes/t1/editar', state: null });
    expect(newTripTarget('t1', '/mis-viajes')).toEqual({ to: '/mis-viajes/t1/editar', state: null });
  });

  it('entiende lo que llega en el estado de la navegación', () => {
    expect(wantsSearchFocus({ focusSearch: true })).toBe(true);
    expect(wantsSearchFocus(null)).toBe(false);
    expect(wantsSearchFocus({ focusSearch: 'sí' })).toBe(false);
  });
});
