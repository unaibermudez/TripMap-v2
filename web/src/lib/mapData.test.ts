import { describe, expect, it } from 'vitest';
import { legsCollection, stopIndexOf, stopsCollection } from '@/lib/mapData';
import { legGeometries } from '@/lib/route';
import type { Trip } from '@/lib/schema';
import { testStop, testTrip } from '@/lib/testing';

/** Cuatro paradas en dos capítulos: "norte" es a y b, "sur" es c y d. */
function makeTrip(): Trip {
  return testTrip([
    ['norte', [testStop('a', [0, 0]), testStop('b', [1, 0])]],
    ['sur', [testStop('c', [2, 1], { arrivalMode: 'car' }), testStop('d', [3, 1])]],
  ]);
}
describe('stopsCollection', () => {
  it('da un punto por parada, en el orden del fichero', () => {
    const { features } = stopsCollection(makeTrip());

    expect(features).toHaveLength(4);
    expect(features.map((feature) => feature.properties.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(features.map((feature) => feature.properties.index)).toEqual([0, 1, 2, 3]);
  });

  it('lleva las coordenadas de la parada', () => {
    const first = stopsCollection(makeTrip()).features[0];

    expect(first?.geometry).toEqual({ type: 'Point', coordinates: [0, 0] });
  });

  it('pinta cada parada con el color de su capítulo', () => {
    const { features } = stopsCollection(makeTrip());

    expect(features.map((feature) => feature.properties.color)).toEqual([
      '#c2410c',
      '#c2410c',
      '#0f766e',
      '#0f766e',
    ]);
  });

  it('falla si una parada apunta a un capítulo que no existe', () => {
    const trip = makeTrip();
    const stop = trip.stops[0];
    if (stop === undefined) throw new Error('El fixture tiene paradas.');
    stop.chapterId = 'este';

    expect(() => stopsCollection(trip)).toThrow(/"este"/);
  });
});

describe('legsCollection', () => {
  it('da una línea por leg, en orden', () => {
    const trip = makeTrip();
    const { features } = legsCollection(trip, legGeometries(trip, {}));

    expect(features).toHaveLength(trip.stops.length - 1);
    expect(features.map((feature) => feature.properties.index)).toEqual([0, 1, 2]);
  });

  it('cada línea es la geometría de su leg', () => {
    const trip = makeTrip();
    const geometries = legGeometries(trip, {});
    const { features } = legsCollection(trip, geometries);

    expect(features.map((feature) => feature.geometry.coordinates)).toEqual(geometries);
  });

  it('pinta cada leg con el capítulo de la parada de llegada', () => {
    const trip = makeTrip();
    const { features } = legsCollection(trip, legGeometries(trip, {}));

    // b→c cruza la frontera entre capítulos y ya lleva el color de "sur".
    expect(features.map((feature) => feature.properties.color)).toEqual([
      '#c2410c',
      '#0f766e',
      '#0f766e',
    ]);
  });

  it('la ruta hasta la parada N son los N primeros legs y acaba en ella (§2.6)', () => {
    const trip = makeTrip();
    const { features } = legsCollection(trip, legGeometries(trip, {}));

    for (const [index, stop] of trip.stops.entries()) {
      const travelled = features.filter((feature) => feature.properties.index < index);
      expect(travelled).toEqual(features.slice(0, index));
      if (index === 0) continue;
      expect(travelled.at(-1)?.geometry.coordinates.at(-1)).toEqual(stop.coords);
    }
  });

  it('los legs encadenan: cada uno empieza donde acaba el anterior', () => {
    const trip = makeTrip();
    const { features } = legsCollection(trip, legGeometries(trip, {}));

    for (const [index, feature] of features.entries()) {
      if (index === 0) continue;
      const previous = features[index - 1];
      expect(feature.geometry.coordinates.at(0)).toEqual(previous?.geometry.coordinates.at(-1));
    }
  });
});

describe('stopIndexOf', () => {
  it('lee el índice de las propiedades de un feature', () => {
    const feature = stopsCollection(makeTrip()).features[2];

    expect(stopIndexOf(feature?.properties)).toBe(2);
  });

  it('acepta el índice 0', () => {
    expect(stopIndexOf({ index: 0 })).toBe(0);
  });

  it('rechaza lo que no sea un índice de parada', () => {
    expect(stopIndexOf(undefined)).toBeNull();
    expect(stopIndexOf(null)).toBeNull();
    expect(stopIndexOf({})).toBeNull();
    expect(stopIndexOf({ index: '2' })).toBeNull();
    expect(stopIndexOf({ index: 1.5 })).toBeNull();
    expect(stopIndexOf({ index: -1 })).toBeNull();
    expect(stopIndexOf({ index: Number.NaN })).toBeNull();
  });
});

