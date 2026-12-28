import { describe, expect, it } from 'vitest';
import { photoToPreload, savesData } from '@/lib/preload';
import { createTripStore } from '@/lib/store';
import type { Trip } from '@/lib/schema';

const photo = (name: string) => ({ src: `/photos/${name}.jpg`, width: 4, height: 3 });
const trip = {
  chapters: [],
  stops: [
    { id: 'a', photos: [photo('a1')] },
    { id: 'b', photos: [photo('b1'), photo('b2'), photo('b3')] },
    { id: 'c', photos: [photo('c1'), photo('c2')] },
    { id: 'd', photos: [] },
  ],
} as unknown as Trip;

const next = (store: ReturnType<typeof createTripStore>) => photoToPreload(store.getState())?.src ?? null;

describe('qué foto se precarga', () => {
  it('fuera de la galería, la primera de la parada siguiente en el sentido del paso', () => {
    const store = createTripStore(trip);
    expect(next(store)).toBe('/photos/b1.jpg');
    store.getState().goToStop(2);
    expect(next(store)).toBeNull(); // la siguiente no tiene fotos
    store.getState().prev();
    expect(next(store)).toBe('/photos/a1.jpg');
    store.getState().pickStop(2);
    expect(next(store)).toBeNull();
  });

  it('en los extremos del viaje no hay vecina', () => {
    const store = createTripStore(trip);
    store.getState().goToStop(1);
    store.getState().prev();
    expect(next(store)).toBeNull();
  });

  it('en la galería, la foto de al lado hacia donde se iba', () => {
    const store = createTripStore(trip);
    store.getState().goToStop(1);
    store.getState().openGallery(0);
    expect(next(store)).toBe('/photos/b2.jpg');
    store.getState().setPhoto(2);
    expect(next(store)).toBeNull();
    store.getState().prevPhoto();
    expect(next(store)).toBe('/photos/b1.jpg');
  });

  it('abrir la galería mira hacia delante aunque se viniera hacia atrás', () => {
    const store = createTripStore(trip);
    store.getState().goToStop(2);
    store.getState().goToStop(1);
    store.getState().openGallery(1);
    expect(next(store)).toBe('/photos/b3.jpg');
  });
});

describe('cuándo no se precarga', () => {
  it('con ahorro de datos o en 2g', () => {
    expect(savesData({ saveData: true, effectiveType: '4g' })).toBe(true);
    for (const effectiveType of ['slow-2g', '2g']) expect(savesData({ effectiveType })).toBe(true);
  });

  it('en 3g y 4g, o si el navegador no dice nada, sí', () => {
    expect(savesData({ effectiveType: '3g' })).toBe(false);
    expect(savesData({ saveData: false, effectiveType: '4g' })).toBe(false);
    expect(savesData(undefined)).toBe(false);
  });
});
