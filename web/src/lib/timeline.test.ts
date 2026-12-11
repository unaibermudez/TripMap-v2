import { describe, expect, it } from 'vitest';
import { loadTrip } from '@/lib/loader';
import type { Trip } from '@/lib/schema';
import {
  chapterSegments,
  dayMarks,
  labelAlign,
  labelRoom,
  scrollLeftFor,
  stopCenterRatio,
  stopIndexAtRatio,
} from '@/lib/timeline';

/** Cinco paradas en dos capítulos: "norte" es a y b, "sur" es c, d y e. */
function makeTrip(): Trip {
  const stop = (id: string, dayStart: number, x: number, arrivalMode?: 'bus' | 'car') => ({
    id,
    name: id.toUpperCase(),
    country: 'MA',
    coords: [x, 0] as [number, number],
    dayStart,
    title: id.toUpperCase(),
    body: '',
    ...(arrivalMode === undefined ? {} : { arrivalMode }),
  });
  return loadTrip({
    title: 'Prueba',
    startDate: '2023-01-01',
    chapters: [
      {
        id: 'norte',
        title: 'Norte',
        color: '#c2410c',
        stops: [stop('a', 1, 0), stop('b', 10, 1, 'bus')],
      },
      {
        id: 'sur',
        title: 'Sur',
        color: '#0f766e',
        stops: [stop('c', 32, 2, 'car'), stop('d', 41, 3, 'bus'), stop('e', 51, 4, 'bus')],
      },
    ],
  });
}
describe('chapterSegments', () => {
  it('agrupa las paradas por capítulo en el orden del viaje', () => {
    const segments = chapterSegments(makeTrip());

    expect(segments.map((segment) => segment.chapter.id)).toEqual(['norte', 'sur']);
  });

  it('sitúa cada banda por su primera parada y la mide en paradas', () => {
    const segments = chapterSegments(makeTrip());

    expect(segments.map((segment) => segment.startIndex)).toEqual([0, 2]);
    expect(segments.map((segment) => segment.stopCount)).toEqual([2, 3]);
  });

  it('las bandas cubren todas las paradas sin dejar huecos', () => {
    const trip = makeTrip();
    const segments = chapterSegments(trip);
    const covered = segments.reduce((total, segment) => total + segment.stopCount, 0);

    expect(covered).toBe(trip.stops.length);
    expect(segments[0]?.startIndex).toBe(0);
  });

  it('lleva el capítulo entero, no solo su id', () => {
    const first = chapterSegments(makeTrip())[0];

    expect(first?.chapter.title).toBe('Norte');
    expect(first?.chapter.color).toBe('#c2410c');
  });

  it('falla si una parada apunta a un capítulo que no existe', () => {
    const trip = makeTrip();
    const stop = trip.stops[0];
    if (stop === undefined) throw new Error('El fixture tiene paradas.');
    stop.chapterId = 'este';

    expect(() => chapterSegments(trip)).toThrow(/"este"/);
  });
});

describe('stopCenterRatio', () => {
  it('centra cada parada en su franja', () => {
    expect(stopCenterRatio(0, 4)).toBe(0.125);
    expect(stopCenterRatio(3, 4)).toBe(0.875);
  });

  it('reparte las franjas por igual, no por fechas (§2.8)', () => {
    const centres = [0, 1, 2, 3].map((index) => stopCenterRatio(index, 4));
    const gaps = centres.slice(1).map((centre, index) => centre - (centres[index] ?? 0));

    expect(gaps).toEqual([0.25, 0.25, 0.25]);
  });

  it('con una sola parada la pone en el medio', () => {
    expect(stopCenterRatio(0, 1)).toBe(0.5);
  });
});

describe('stopIndexAtRatio', () => {
  it('devuelve la parada de la franja donde cae la posición', () => {
    expect(stopIndexAtRatio(0.1, 4)).toBe(0);
    expect(stopIndexAtRatio(0.26, 4)).toBe(1);
    expect(stopIndexAtRatio(0.99, 4)).toBe(3);
  });

  it('el centro de una parada devuelve esa misma parada', () => {
    for (const index of [0, 1, 2, 3]) {
      expect(stopIndexAtRatio(stopCenterRatio(index, 4), 4)).toBe(index);
    }
  });

  it('fuera de la pista se queda en el extremo', () => {
    // Es lo que pasa al arrastrar el cursor más allá del borde.
    expect(stopIndexAtRatio(-2, 4)).toBe(0);
    expect(stopIndexAtRatio(1, 4)).toBe(3);
    expect(stopIndexAtRatio(7.5, 4)).toBe(3);
  });

  it('sin medidas de layout cae en la primera parada en vez de en NaN', () => {
    expect(stopIndexAtRatio(Number.NaN, 4)).toBe(0);
  });
});

describe('scrollLeftFor', () => {
  it('no desplaza nada si el punto ya está a la vista con su margen', () => {
    expect(scrollLeftFor(300, 0, 800, 72)).toBeNull();
  });

  it('desplaza a la izquierda si el punto se sale por delante', () => {
    expect(scrollLeftFor(100, 200, 800, 72)).toBe(28);
  });

  it('desplaza a la derecha si el punto se sale por detrás', () => {
    expect(scrollLeftFor(1000, 0, 800, 72)).toBe(272);
  });

  it('nunca pide un desplazamiento negativo', () => {
    expect(scrollLeftFor(10, 100, 800, 72)).toBe(0);
  });

  it('empieza a desplazar en cuanto el punto se come su margen', () => {
    // Con 800 de ancho y 100 de margen, el punto puede llegar hasta 700.
    expect(scrollLeftFor(700, 0, 800, 100)).toBeNull();
    expect(scrollLeftFor(750, 0, 800, 100)).toBe(50);
  });
});

describe('dayMarks', () => {
  const day = (dayStart: number) => ({ dayStart });
  const start = '2026-04-29';

  it('marca la primera parada de cada día', () => {
    const stops = [day(1), day(1), day(2), day(2)];

    expect(dayMarks(start, stops, 1)).toEqual([
      { localIndex: 0, label: '29 abr' },
      { localIndex: 2, label: '30 abr' },
    ]);
  });

  it('sin fecha de inicio las etiquetas son «Día N»', () => {
    expect(dayMarks(undefined, [day(1), day(2)], 1).map((mark) => mark.label)).toEqual([
      'Día 1',
      'Día 2',
    ]);
  });

  it('se salta el día que caería demasiado cerca del anterior mostrado', () => {
    const stops = [day(1), day(2), day(3), day(4)];

    // Con dos franjas de hueco, el 2 y el 4 chocarían con la etiqueta previa.
    expect(dayMarks(start, stops, 2).map((mark) => mark.localIndex)).toEqual([0, 2]);
  });

  it('mide el hueco desde la última etiqueta mostrada, no desde la omitida', () => {
    const stops = [day(1), day(2), day(3)];

    expect(dayMarks(start, stops, 2).map((mark) => mark.localIndex)).toEqual([0, 2]);
    expect(dayMarks(start, stops, 3).map((mark) => mark.localIndex)).toEqual([0]);
  });

  it('un día que vuelve tras otro distinto cuenta como día nuevo', () => {
    // El orden es el del documento, no el de los días.
    const stops = [day(1), day(2), day(1)];

    expect(dayMarks(start, stops, 1).map((mark) => mark.label)).toEqual(['29 abr', '30 abr', '29 abr']);
  });

  it('sin paradas no hay etiquetas', () => {
    expect(dayMarks(start, [], 2)).toEqual([]);
  });
});
describe('labelAlign', () => {
  it('abre hacia dentro en los extremos y centra el resto', () => {
    expect(labelAlign(0, 5)).toBe('start');
    expect(labelAlign(2, 5)).toBe('center');
    expect(labelAlign(4, 5)).toBe('end');
  });

  it('con una sola parada la centra', () => {
    expect(labelAlign(0, 1)).toBe('center');
  });
});

describe('labelRoom', () => {
  it('en los extremos deja lo que queda hacia dentro', () => {
    expect(labelRoom(0, 4)).toBe(0.875);
    expect(labelRoom(3, 4)).toBe(0.875);
  });

  it('centrado, limita por el lado más cercano al borde', () => {
    // La segunda de cinco está a 0.3: solo hay 0.3 a su izquierda.
    expect(labelRoom(1, 5)).toBeCloseTo(0.6);
    expect(labelRoom(2, 5)).toBeCloseTo(1);
  });

  it('con una sola parada tiene toda la pista', () => {
    expect(labelRoom(0, 1)).toBe(1);
  });
});

