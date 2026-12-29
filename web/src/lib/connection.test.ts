import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchConnection } from '@/lib/connection';
import { createTripStore } from '@/lib/store';
import { testStop, testTrip } from '@/lib/testing';

function setup() {
  const state = { online: true, reachable: true };
  const target = new EventTarget();
  const store = createTripStore(testTrip([['norte', [testStop('a', [0, 0])]]]));
  const reaches = vi.fn(async () => state.reachable);
  const stop = watchConnection(store, { target, isOnline: () => state.online, reaches });
  const go = (online: boolean) => {
    state.online = online;
    target.dispatchEvent(new Event(online ? 'online' : 'offline'));
  };
  const fail = async (url: string) => {
    store.getState().reportLoadFailure(url);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { state, store, reaches, stop, go, fail, offline: () => store.getState().isOffline };
}

describe('watchConnection', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('sigue a `online` y `offline`', () => {
    const { go, offline } = setup();
    expect(offline()).toBe(false);
    go(false);
    expect(offline()).toBe(true);
    go(true);
    expect(offline()).toBe(false);
  });

  it('un fallo de carga con el servidor contestando (un 404) no es estar sin red', async () => {
    const { fail, offline, reaches } = setup();
    await fail('/foto.jpg');
    expect(reaches).toHaveBeenCalledWith('/foto.jpg');
    expect(offline()).toBe(false);
  });

  it('sin respuesta, avisa aunque el navegador se crea conectado, y reintenta hasta que vuelve', async () => {
    const { state, fail, offline } = setup();
    state.reachable = false;
    await fail('/tesela');
    expect(offline()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(offline()).toBe(true);
    state.reachable = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(offline()).toBe(false);
  });

  it('al soltarlo deja de probar', async () => {
    const { state, fail, stop, reaches } = setup();
    state.reachable = false;
    await fail('/tesela');
    stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reaches).toHaveBeenCalledTimes(1);
  });
});
