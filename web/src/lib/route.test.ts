import type { Position } from 'geojson';
import { describe, expect, it } from 'vitest';
import { islandia as fixture, islandiaGeometries } from '@/fixtures/islandia';
import { loadTrip } from '@/lib/loader';
import { legGeometries, tripBounds, cutLine, type GeometryTable } from '@/lib/route';
import type { Coords, Trip, TripInput } from '@/lib/schema';

type Mode = NonNullable<TripInput['chapters'][number]['stops'][number]['arrivalMode']>;

function stop(
  id: string,
  coords: Coords,
  extra: { arrivalMode?: Mode; arrivalVia?: Coords[] } = {},
) {
  return { id, name: id.toUpperCase(), country: 'MA', coords, dayStart: 1, title: id, body: '', ...extra };
}

/** Dos paradas y un único tramo, para aislar el comportamiento por modo de llegada. */
function makeSingleLegTrip(mode: Mode): Trip {
  return loadTrip({
    title: 'Prueba',
    chapters: [
      {
        id: 'unico',
        title: 'Único',
        color: '#c2410c',
        stops: [stop('a', [0, 0]), stop('b', [10, 0], { arrivalMode: mode })],
      },
    ],
  });
}

/**
 * Cuatro paradas en dos capítulos, con coordenadas redondas para poder razonar
 * sobre la geometría: el tramo a→b es horizontal y sin `arrivalVia`, el b→c
 * cambia de capítulo con un `arrivalVia` muy al este, y el c→d se queda dentro
 * de "sur" con uno muy al norte.
 */
function makeTrip(): Trip {
  return loadTrip({
    title: 'Prueba',
    chapters: [
      {
        id: 'norte',
        title: 'Norte',
        color: '#c2410c',
        stops: [stop('a', [0, 0]), stop('b', [10, 0], { arrivalMode: 'bus' })],
      },
      {
        id: 'sur',
        title: 'Sur',
        color: '#0f766e',
        stops: [
          stop('c', [10, 10], { arrivalMode: 'car', arrivalVia: [[20, 5]] }),
          stop('d', [20, 10], { arrivalMode: 'bus', arrivalVia: [[15, 20]] }),
        ],
      },
    ],
  });
}
function geometryAt(geometries: readonly Position[][], index: number): Position[] {
  const geometry = geometries[index];
  if (geometry === undefined) throw new Error(`No hay geometría para el tramo ${index}.`);
  return geometry;
}

function xy(position: Position | undefined): Coords {
  const [x, y] = position ?? [];
  if (x === undefined || y === undefined) throw new Error('Coordenada incompleta.');
  return [x, y];
}

function stopAt(trip: Trip, index: number): Trip['stops'][number] {
  const stop = trip.stops[index];
  if (stop === undefined) throw new Error(`El fixture del test no tiene parada ${index}.`);
  return stop;
}

describe('legGeometries', () => {
  it('devuelve una geometría por tramo', () => {
    const trip = makeTrip();
    expect(legGeometries(trip, {})).toHaveLength(trip.stops.length - 1);
  });

  it('empieza y acaba exactamente en las paradas del tramo', () => {
    const trip = makeTrip();
    const geometries = legGeometries(trip, {});

    for (const index of trip.stops.slice(1).keys()) {
      const coordinates = geometryAt(geometries, index);
      expect(coordinates.at(0)).toEqual(stopAt(trip, index).coords);
      expect(coordinates.at(-1)).toEqual(stopAt(trip, index + 1).coords);
    }
  });

  it('un tramo sin arrivalVia es una recta entre las dos paradas', () => {
    const coordinates = geometryAt(legGeometries(makeTrip(), {}), 0);

    expect(coordinates.length).toBeGreaterThan(2);
    // De [0, 0] a [10, 0]: todo punto de la recta tiene latitud 0.
    for (const position of coordinates) {
      const [x, y] = xy(position);
      expect(y).toBeCloseTo(0, 10);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(10);
    }
  });

  it('un tramo con arrivalVia pasa por el waypoint', () => {
    const coordinates = geometryAt(legGeometries(makeTrip(), {}), 1);
    const distances = coordinates.map((position) => {
      const [x, y] = xy(position);
      return Math.hypot(x - 20, y - 5);
    });

    expect(Math.min(...distances)).toBeLessThan(0.01);
  });
});

describe('legGeometries: arco para avión, tren y barco', () => {
  it.each(['plane', 'train', 'boat'] as const)(
    'el tramo en %s empieza y acaba exacto en las paradas, con un arco de más de dos puntos',
    (mode) => {
      const [coordinates] = legGeometries(makeSingleLegTrip(mode), {});
      if (coordinates === undefined) throw new Error('Se esperaba geometría para el tramo.');

      expect(coordinates.at(0)).toEqual([0, 0]);
      expect(coordinates.at(-1)).toEqual([10, 0]);
      expect(coordinates.length).toBeGreaterThan(2);
    },
  );

  it('un tramo por carretera no lleva arco: sigue siendo el spline decorativo de siempre', () => {
    const [coordinates] = legGeometries(makeSingleLegTrip('car'), {});
    if (coordinates === undefined) throw new Error('Se esperaba geometría para el tramo.');

    // Sin `via`, dos puntos: `bezierSpline` da la recta, latitud siempre 0.
    for (const position of coordinates) {
      const [, y] = xy(position);
      expect(y).toBeCloseTo(0, 10);
    }
  });

  it('falla si el arco cruza el antimeridiano, sin caer a ningún fallback silencioso', () => {
    const trip = loadTrip({
      title: 'Prueba',
      chapters: [
        {
          id: 'unico',
          title: 'Único',
          color: '#c2410c',
          stops: [stop('a', [179, 0]), stop('b', [-179, 0], { arrivalMode: 'plane' })],
        },
      ],
    });
    expect(() => legGeometries(trip, {})).toThrow(/antimeridiano/);
  });
});

describe('legGeometries: tabla de rutas por carretera', () => {
  it('usa la geometría inyectada cuando existe para la parada de llegada', () => {
    const roadRoutes: GeometryTable = {
      b: [
        [0, 0],
        [5, 3],
        [10, 0],
      ],
    };

    const [coordinates] = legGeometries(makeSingleLegTrip('car'), roadRoutes);
    if (coordinates === undefined) throw new Error('Se esperaba geometría para el tramo.');

    expect(coordinates).toContainEqual([5, 3]);
  });

  it('corrige a la coordenada exacta de la parada aunque la tabla traiga un extremo "sucio"', () => {
    const roadRoutes: GeometryTable = {
      // Un motor de rutas engancha el punto pedido a la carretera más cercana,
      // no siempre a la coordenada exacta.
      b: [
        [0.0004, -0.0002],
        [5, 3],
        [10.0003, 0.0001],
      ],
    };

    const [coordinates] = legGeometries(makeSingleLegTrip('car'), roadRoutes);
    if (coordinates === undefined) throw new Error('Se esperaba geometría para el tramo.');

    expect(coordinates.at(0)).toEqual([0, 0]);
    expect(coordinates.at(-1)).toEqual([10, 0]);
  });

  it('sin entrada en la tabla cae al spline decorativo de siempre', () => {
    const conEntradaAjena: GeometryTable = { x: [[0, 0], [1, 1]] };

    const [coordinates] = legGeometries(makeSingleLegTrip('car'), conEntradaAjena);
    const [esperado] = legGeometries(makeSingleLegTrip('car'), {});

    expect(coordinates).toEqual(esperado);
  });

  it('un tramo en avión ignora una entrada de carretera para el mismo par de paradas', () => {
    const roadRoutes: GeometryTable = {
      // Muy lejos de la línea recta: fácil de detectar si "ganara" sobre el arco.
      b: [
        [0, 0],
        [5, -8],
        [10, 0],
      ],
    };

    const [coordinates] = legGeometries(makeSingleLegTrip('plane'), roadRoutes);
    if (coordinates === undefined) throw new Error('Se esperaba geometría para el tramo.');

    expect(coordinates).not.toContainEqual([5, -8]);
    expect(coordinates.length).toBeGreaterThan(3);
  });
});

describe('tripBounds', () => {
  it('encierra todas las paradas y los tramos que se salen de ellas', () => {
    const trip = makeTrip();
    const [minX, minY, maxX, maxY] = tripBounds(trip, legGeometries(trip, {}));

    // Las paradas llegan a [20, 10], pero el arrivalVia del tramo c→d sube hasta
    // [15, 20].
    expect(minX).toBeCloseTo(0, 10);
    expect(minY).toBeCloseTo(0, 10);
    expect(maxX).toBeGreaterThanOrEqual(20);
    expect(maxY).toBeGreaterThan(19);
  });

  it('con los datos reales encierra todas las paradas', () => {
    const [minX, minY, maxX, maxY] = tripBounds(fixture, legGeometries(fixture, islandiaGeometries));

    for (const stop of fixture.stops) {
      expect(stop.coords[0]).toBeGreaterThanOrEqual(minX);
      expect(stop.coords[0]).toBeLessThanOrEqual(maxX);
      expect(stop.coords[1]).toBeGreaterThanOrEqual(minY);
      expect(stop.coords[1]).toBeLessThanOrEqual(maxY);
    }
  });
});



describe('viajes mínimos del editor', () => {
  it('una sola parada no tiene tramos y su encuadre es el punto', () => {
    const trip = loadTrip({ title: 'Uno', chapters: [{ id: 'u', title: 'U', color: '#c2410c', stops: [stop('a', [-20, 64])] }] });
    const legs = legGeometries(trip, {});
    expect(legs).toEqual([]);
    expect(tripBounds(trip, legs)).toEqual([-20, 64, -20, 64]);
  });

  it('dos paradas en el mismo sitio dan un tramo finito, por spline y por arco', () => {
    const trip = loadTrip({
      title: 'Mismo sitio',
      chapters: [
        { id: 'u', title: 'U', color: '#c2410c', stops: [stop('a', [-20, 64])] },
        { id: 'v', title: 'V', color: '#0f766e', stops: [stop('b', [-20, 64], { arrivalMode: 'car' }), stop('c', [-20, 64], { arrivalMode: 'plane' })] },
      ],
    });
    const legs = legGeometries(trip, {});
    expect(legs).toHaveLength(2);
    expect(legs.flat().flat().every(Number.isFinite)).toBe(true);
    expect(tripBounds(trip, legs).every(Number.isFinite)).toBe(true);
  });
});

describe('cutLine', () => {
  const line = [[0, 0], [2, 0], [2, 2]];

  it('corta por la fracción de su longitud', () => {
    expect(cutLine(line, 0.25)).toEqual([[0, 0], [1, 0]]);
    expect(cutLine(line, 0.75)).toEqual([[0, 0], [2, 0], [2, 1]]);
    expect(cutLine(line, 1)).toEqual(line);
  });

  it('al empezar ya es una línea válida', () => {
    expect(cutLine(line, 0)).toEqual([[0, 0], [0, 0]]);
  });
});
