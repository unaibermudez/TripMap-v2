import { describe, expect, it } from 'vitest';
import { loadTrip } from '@/lib/loader';
import type { Trip } from '@/lib/schema';
import { chapterSegments } from '@/lib/chapterSegments';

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
