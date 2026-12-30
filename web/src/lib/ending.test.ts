import { describe, expect, it } from 'vitest';
import { cumulativeLengths, drawnRoute, lastPhoto, lastPhotoCaption } from '@/lib/ending';
import { islandia as trip } from '@/fixtures/islandia';

const stops = trip.stops;

describe('lastPhoto', () => {
  it('en Islandia es la de Blue Lagoon, aunque la última parada no tiene fotos', () => {
    expect(stops.at(-1)?.photos).toHaveLength(0);
    const found = lastPhoto(trip);
    expect(found?.stop.name).toBe('Blue Lagoon');
    expect(found?.photo).toBe(found?.stop.photos.at(-1));
  });

  it('sin fotos en el viaje no hay ninguna', () => {
    expect(lastPhoto({ stops: stops.map((stop) => ({ ...stop, photos: [] })) })).toBeNull();
  });
});

describe('lastPhotoCaption', () => {
  it('lleva la parada y su fecha escrita, y sin fecha de inicio solo la parada', () => {
    const stop = lastPhoto(trip)?.stop;
    if (stop === undefined) throw new Error('sin foto');
    expect(lastPhotoCaption(trip.startDate, stop)).toBe('Blue Lagoon, sábado 9 de mayo');
    expect(lastPhotoCaption(undefined, stop)).toBe('Blue Lagoon');
  });
});

describe('drawnRoute', () => {
  // Dos tramos en el ecuador: el segundo mide el triple.
  const cumulative = cumulativeLengths([
    [[0, 0], [1, 0]],
    [[1, 0], [4, 0]],
  ]);

  it('avanza por longitud, tramo a tramo', () => {
    expect(cumulative).toEqual([1, 4]);
    expect(drawnRoute(cumulative, 0)).toEqual({ legs: 0, fraction: 0 });
    expect(drawnRoute(cumulative, 0.125)).toEqual({ legs: 0, fraction: 0.5 });
    expect(drawnRoute(cumulative, 0.625)).toEqual({ legs: 1, fraction: 0.5 });
    expect(drawnRoute(cumulative, 1)).toEqual({ legs: 2, fraction: 0 });
  });

  it('sin tramos o sin longitud ya está entero', () => {
    expect(drawnRoute([], 0)).toEqual({ legs: 0, fraction: 0 });
    expect(drawnRoute([0], 0.5)).toEqual({ legs: 1, fraction: 0 });
  });
});
