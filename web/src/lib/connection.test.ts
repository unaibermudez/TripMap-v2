import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchConnection } from '@/lib/connection';
import { createTripStore } from '@/lib/store';
import { testStop, testTrip } from '@/lib/testing';

function setup() {
  const state = { online: true, reachable: true, hidden: false };
  const target = new EventTarget();
  const store = createTripStore(testTrip([['norte', [testStop('a', [0, 0])]]]));
  const reaches = vi.fn(async () => state.reachable);
  const stop = watchConnection(store, { target, isOnline: () => state.online, isHidden: () => state.hidden, reachesOrigin: reaches });
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const go = async (online: boolean) => {
    state.online = online;
    target.dispatchEvent(new Event(online ? 'online' : 'offline'));
    await wait(0);
  };
  const show = async (visible: boolean) => {
    state.hidden = !visible;
    target.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
  };
  const fail = async () => {
    store.getState().reportLoadFailure();
    await wait(0);
  };
  return { state, reaches, stop, go, show, fail, wait, offline: () => store.getState().isOffline };
}

describe('watchConnection', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('sigue a `online` y `offline`', async () => {
    const { go, offline } = setup();
    expect(offline()).toBe(false);
    await go(false);
    expect(offline()).toBe(true);
    await go(true);
    expect(offline()).toBe(false);
  });

  it('un fallo de carga con nuestro origen contestando no es estar sin red', async () => {
    const { fail, offline, reaches, wait } = setup();
    await fail();
    expect(offline()).toBe(false);
    await wait(120_000);
    expect(reaches).toHaveBeenCalledTimes(1);
  });

  it('sin respuesta, avisa y reintenta cada vez más espaciado hasta que vuelve', async () => {
    const { state, fail, offline, reaches, wait } = setup();
    state.reachable = false;
    await fail();
    expect(offline()).toBe(true);
    // A los 5, 15, 35, 75 y 135 s.
    await wait(135_000);
    expect(reaches).toHaveBeenCalledTimes(6);
    state.reachable = true;
    await wait(60_000);
    expect(offline()).toBe(false);
  });

  it('con la pestaña oculta no pregunta, y al volver lo hace enseguida', async () => {
    const { state, fail, show, offline, reaches, wait } = setup();
    state.reachable = false;
    await fail();
    await show(false);
    await wait(300_000);
    expect(reaches).toHaveBeenCalledTimes(1);
    state.reachable = true;
    await show(true);
    expect(offline()).toBe(false);
  });

  it('al soltarlo deja de probar', async () => {
    const { state, fail, stop, reaches, wait } = setup();
    state.reachable = false;
    await fail();
    stop();
    await wait(60_000);
    expect(reaches).toHaveBeenCalledTimes(1);
  });
});
