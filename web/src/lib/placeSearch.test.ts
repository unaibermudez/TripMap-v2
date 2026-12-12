import { describe, expect, it } from 'vitest';
import {
  countryCodeOf,
  createPlaceSearch,
  DEBOUNCE_MS,
  nextActiveIndex,
  searchableQuery,
  searchErrorMessage,
  type PlaceResult,
  type SearchState,
} from '@/lib/placeSearch';

describe('searchableQuery', () => {
  it('recorta y exige dos caracteres', () => {
    expect(searchableQuery(' a ')).toBeNull();
    expect(searchableQuery('  Va ')).toBe('Va');
  });
});

describe('searchErrorMessage', () => {
  it('distingue límite, caída y otros fallos', () => {
    expect(searchErrorMessage(429)).toBe('Demasiadas búsquedas; espera un momento');
    expect(searchErrorMessage(503)).toBe('El buscador no responde; coloca la parada con un clic en el mapa');
    expect(searchErrorMessage(null)).toContain('clic en el mapa');
    expect(searchErrorMessage(400)).toContain('prueba de nuevo');
  });
});

describe('nextActiveIndex', () => {
  it('recorre la lista dando la vuelta', () => {
    expect(nextActiveIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(nextActiveIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(nextActiveIndex(-1, 'ArrowUp', 3)).toBe(2);
    expect(nextActiveIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(nextActiveIndex(1, 'Home', 3)).toBe(0);
    expect(nextActiveIndex(0, 'End', 3)).toBe(2);
    expect(nextActiveIndex(0, 'ArrowDown', 0)).toBe(-1);
  });
});

describe('countryCodeOf', () => {
  it('solo acepta dos letras', () => {
    expect(countryCodeOf('is')).toBe('IS');
    expect(countryCodeOf('ISL')).toBeNull();
    expect(countryCodeOf(null)).toBeNull();
    expect(countryCodeOf(undefined)).toBeNull();
  });
});

describe('createPlaceSearch', () => {
  const place = { name: 'Vík' } as PlaceResult;

  function setup() {
    const states: SearchState[] = [];
    const timers = new Map<number, { callback: () => void; ms: number }>();
    let nextTimer = 0;
    const requests: {
      query: string;
      signal: AbortSignal;
      resolve: (value: { status: number; data: PlaceResult[] | undefined }) => void;
      reject: (reason: unknown) => void;
    }[] = [];
    const machine = createPlaceSearch(
      {
        setTimer: (callback, ms) => {
          timers.set(++nextTimer, { callback, ms });
          return nextTimer;
        },
        clearTimer: (handle) => {
          if (typeof handle === 'number') timers.delete(handle);
        },
        fetchPlaces: (query, signal) =>
          new Promise((resolve, reject) => {
            requests.push({ query, signal, resolve, reject });
          }),
      },
      (state) => states.push(state),
    );
    const fire = () => {
      for (const [handle, { callback }] of [...timers]) {
        timers.delete(handle);
        callback();
      }
    };
    const last = () => states.at(-1);
    return { machine, states, timers, requests, fire, last };
  }

  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it('un texto corto vuelve a idle sin temporizador', () => {
    const { machine, timers, last } = setup();
    machine.search('a');
    expect(last()).toEqual({ status: 'idle' });
    expect(timers.size).toBe(0);
  });

  it('pasa a cargando, espera el debounce y llega a done', async () => {
    const { machine, timers, requests, fire, last } = setup();
    machine.search('Vik');
    expect(last()).toEqual({ status: 'loading' });
    expect([...timers.values()][0]?.ms).toBe(DEBOUNCE_MS);
    expect(requests).toHaveLength(0);
    fire();
    expect(requests.map((r) => r.query)).toEqual(['Vik']);
    requests[0]?.resolve({ status: 200, data: [place] });
    await tick();
    expect(last()).toEqual({ status: 'done', results: [place] });
  });

  it('una lista vacía es done con cero resultados', async () => {
    const { machine, requests, fire, last } = setup();
    machine.search('zzz');
    fire();
    requests[0]?.resolve({ status: 200, data: [] });
    await tick();
    expect(last()).toEqual({ status: 'done', results: [] });
  });

  it('una pulsación nueva cancela el temporizador pendiente', () => {
    const { machine, timers, requests, fire } = setup();
    machine.search('Vi');
    machine.search('Vik');
    expect(timers.size).toBe(1);
    fire();
    expect(requests.map((r) => r.query)).toEqual(['Vik']);
  });

  it('una respuesta lenta no pisa a la más nueva', async () => {
    const { machine, requests, fire, last } = setup();
    machine.search('Vik');
    fire();
    machine.search('Vikin');
    expect(requests[0]?.signal.aborted).toBe(true);
    fire();
    requests[1]?.resolve({ status: 200, data: [place] });
    await tick();
    requests[0]?.resolve({ status: 200, data: [] });
    await tick();
    expect(last()).toEqual({ status: 'done', results: [place] });
  });

  it('429, 503 y fallo de red dan su mensaje', async () => {
    const { machine, requests, fire, last } = setup();
    for (const [status, message] of [
      [429, searchErrorMessage(429)],
      [503, searchErrorMessage(503)],
    ] as const) {
      machine.search('Vik');
      fire();
      requests.at(-1)?.resolve({ status, data: undefined });
      await tick();
      expect(last()).toEqual({ status: 'error', message });
    }
    machine.search('Vik');
    fire();
    requests.at(-1)?.reject(new TypeError('Failed to fetch'));
    await tick();
    expect(last()).toEqual({ status: 'error', message: searchErrorMessage(null) });
  });

  it('un rechazo por cancelación no es un error', async () => {
    const { machine, requests, fire, last } = setup();
    machine.search('Vik');
    fire();
    machine.reset();
    requests[0]?.reject(new DOMException('aborted', 'AbortError'));
    await tick();
    expect(last()).toEqual({ status: 'idle' });
  });

  it('cancel no notifica y la máquina sigue siendo usable', async () => {
    const { machine, states, requests, fire, last } = setup();
    machine.search('Vik');
    const count = states.length;
    machine.cancel();
    expect(states).toHaveLength(count);
    fire();
    expect(requests).toHaveLength(0);
    machine.search('Vik');
    fire();
    requests[0]?.resolve({ status: 200, data: [place] });
    await tick();
    expect(last()).toEqual({ status: 'done', results: [place] });
  });
});
