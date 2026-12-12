import { describe, expect, it } from 'vitest';
import type { Draft, DraftChapter, DraftStop } from '@/lib/editor';
import {
  editorBounds,
  editorLegs,
  editorStops,
  hasValidCoords,
  placementTarget,
  roundCoords,
  stopCoordsOf,
  stopIdOf,
} from '@/lib/editorMap';

function stop(id: string, coords: number[]): DraftStop {
  return {
    id,
    slug: id,
    name: id,
    title: id,
    country: 'IS',
    coords,
    dayStart: 1,
    dayEnd: null,
    arrivalMode: null,
    arrivalVia: [],
    body: '',
    photos: [],
  };
}

function chapter(id: string, color: string, stops: DraftStop[]): DraftChapter {
  return { id, title: id, subtitle: '', color, isNew: false, stops };
}

const draft: Draft = {
  chapters: [
    chapter('c1', '#111111', [stop('a', [-21, 64]), stop('b', [])]),
    chapter('c2', '#222222', [stop('c', [-18, 65]), stop('d', [Number.NaN, 64]), stop('e', [-16, 66])]),
  ],
};

describe('hasValidCoords', () => {
  it('acepta [lng, lat] en rango y rechaza vacías, NaN y fuera de rango', () => {
    expect(hasValidCoords([-21, 64])).toBe(true);
    expect(hasValidCoords([])).toBe(false);
    expect(hasValidCoords([1])).toBe(false);
    expect(hasValidCoords([Number.NaN, 1])).toBe(false);
    expect(hasValidCoords([181, 0])).toBe(false);
    expect(hasValidCoords([0, -91])).toBe(false);
  });
});

describe('roundCoords', () => {
  it('redondea a 5 decimales y normaliza la longitud', () => {
    expect(roundCoords(-21.123456789, 64.987654321)).toEqual([-21.12346, 64.98765]);
    expect(roundCoords(190, 10)).toEqual([-170, 10]);
    expect(roundCoords(-190, 10)).toEqual([170, 10]);
  });
});

describe('editorStops', () => {
  it('numera con todas las paradas y omite las sin coordenadas', () => {
    const { features } = editorStops(draft, 'c');
    expect(features.map((f) => f.properties)).toEqual([
      { id: 'a', number: 1, color: '#111111', selected: false },
      { id: 'c', number: 3, color: '#222222', selected: true },
      { id: 'e', number: 5, color: '#222222', selected: false },
    ]);
  });
});

describe('editorLegs', () => {
  it('une las colocadas saltándose las vacías, con el color de la llegada', () => {
    const { features } = editorLegs(draft);
    expect(features.map((f) => [f.geometry.coordinates, f.properties.color])).toEqual([
      [[[-21, 64], [-18, 65]], '#222222'],
      [[[-18, 65], [-16, 66]], '#222222'],
    ]);
  });
  it('sin dos paradas colocadas no hay tramos', () => {
    expect(editorLegs({ chapters: [] }).features).toEqual([]);
  });
});

describe('editorBounds', () => {
  it('envuelve las paradas colocadas', () => {
    expect(editorBounds(draft)).toEqual([-21, 64, -16, 66]);
  });
  it('es null sin paradas colocadas', () => {
    expect(editorBounds({ chapters: [chapter('c', '#000000', [stop('x', [])])] })).toBeNull();
  });
});

describe('stopCoordsOf', () => {
  it('devuelve las coordenadas solo si son válidas', () => {
    expect(stopCoordsOf(draft, 'a')).toEqual([-21, 64]);
    expect(stopCoordsOf(draft, 'b')).toBeNull();
    expect(stopCoordsOf(draft, 'zz')).toBeNull();
    expect(stopCoordsOf(draft, null)).toBeNull();
  });
});

describe('stopIdOf', () => {
  it('lee el id y rechaza lo que no es una cadena', () => {
    expect(stopIdOf({ id: 'a' })).toBe('a');
    expect(stopIdOf({ id: 3 })).toBeNull();
    expect(stopIdOf(null)).toBeNull();
    expect(stopIdOf({})).toBeNull();
  });
});

describe('placementTarget', () => {
  it('sin selección o con una parada que no existe, ninguna', () => {
    expect(placementTarget(draft, null, true)).toBeNull();
    expect(placementTarget(draft, 'zz', true)).toBeNull();
  });

  it('una parada sin coordenadas recibe el clic aunque no se pida', () => {
    expect(placementTarget(draft, 'b', false)).toBe('b');
  });

  it('una parada colocada solo recibe el clic si se ha pedido moverla', () => {
    expect(placementTarget(draft, 'a', false)).toBeNull();
    expect(placementTarget(draft, 'a', true)).toBe('a');
  });
});
