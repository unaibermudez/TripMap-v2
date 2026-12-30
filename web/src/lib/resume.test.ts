import { describe, expect, it } from 'vitest';
import { readResumeStop, rememberStop, type StorageSource } from '@/lib/resume';
import { createTripStore, selectSavedStopIndex } from '@/lib/store';
import { testStop, testTrip } from '@/lib/testing';

const trip = testTrip([['norte', [testStop('a', [0, 0]), testStop('b', [1, 0]), testStop('c', [2, 0])]]]);

function memory(): StorageSource & { saved: Map<string, string> } {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
  return Object.assign(() => storage, { saved });
}

const blocked: StorageSource = () => {
  throw new Error('SecurityError');
};

describe('seguir donde se dejó', () => {
  it('guarda cada parada que se ve, por viaje, y no la portada', () => {
    const storage = memory();
    const store = createTripStore(trip, { intro: true });
    rememberStop(store, storage, 't:uno');
    expect(storage.saved.size).toBe(0);

    store.getState().pickStop(2);
    expect(readResumeStop(storage, 't:uno')).toBe('c');
    expect(readResumeStop(storage, 't:dos')).toBeNull();

    store.getState().showIntro();
    expect(readResumeStop(storage, 't:uno')).toBe('c');
    expect(selectSavedStopIndex(store.getState())).toBe(2);
  });

  it('salir de la portada sin elegir parada no pisa la guardada; elegir la primera, sí', () => {
    const storage = memory();
    storage().setItem('tripmap_stop:t:uno', 'c');
    const store = createTripStore(trip, { intro: true, resumeStopId: 'c' });
    rememberStop(store, storage, 't:uno');

    store.getState().exitOverview();
    store.getState().showOverview();
    store.getState().exitOverview();
    expect(readResumeStop(storage, 't:uno')).toBe('c');

    store.getState().goToStop(0);
    expect(readResumeStop(storage, 't:uno')).toBe('a');
  });

  it('«Empezar» guarda la primera parada aunque antes se saliera de la portada sin elegir', () => {
    const storage = memory();
    const store = createTripStore(trip, { intro: true, resumeStopId: 'c' });
    rememberStop(store, storage, 't:uno');

    store.getState().exitOverview();
    store.getState().showIntro();
    store.getState().startTrip();
    expect(readResumeStop(storage, 't:uno')).toBe('a');
  });

  it('abrir o recargar en la primera parada no pisa la guardada; avanzar, sí', () => {
    const storage = memory();
    storage().setItem('tripmap_stop:t:uno', 'c');
    const store = createTripStore(trip, { intro: true, resumeStopId: 'c' });
    // Lo que hace un `?stop=a` al cargar, antes de empezar a recordar.
    store.getState().goToStop(0);
    rememberStop(store, storage, 't:uno');
    store.getState().showOverview();
    store.getState().exitOverview();
    expect(readResumeStop(storage, 't:uno')).toBe('c');

    store.getState().next();
    expect(readResumeStop(storage, 't:uno')).toBe('b');
    store.getState().prev();
    expect(readResumeStop(storage, 't:uno')).toBe('a');
  });

  it('abrir un enlace a otra parada la guarda', () => {
    const storage = memory();
    const store = createTripStore(trip, { intro: true });
    store.getState().goToStop(1);
    rememberStop(store, storage, 't:uno');
    expect(readResumeStop(storage, 't:uno')).toBe('b');
  });

  it('solo se ofrece en la portada, y ni la primera ni una que ya no existe', () => {
    const saved = (resumeStopId: string, intro = true) =>
      selectSavedStopIndex(createTripStore(trip, { intro, resumeStopId }).getState());
    expect(saved('b')).toBe(1);
    expect(saved('a')).toBeNull();
    expect(saved('borrada')).toBeNull();
    expect(saved('b', false)).toBeNull();
  });

  it('con el almacenamiento bloqueado no pasa nada', () => {
    const store = createTripStore(trip, { intro: true });
    expect(readResumeStop(blocked, 't:uno')).toBeNull();
    rememberStop(store, blocked, 't:uno');
    expect(() => store.getState().pickStop(1)).not.toThrow();
    expect(store.getState().resumeStopId).toBe('b');
  });
});
