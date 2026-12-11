import { describe, expect, it } from 'vitest';
import type { TripView } from '@/api/client';
import { tripFromApi } from '@/lib/apiTrip';
import { TripDataError } from '@/lib/loader';
import { islandia, islandiaGeometries } from '@/fixtures/islandia';
import { islandiaTripGeometry, islandiaTripView } from '@/fixtures/islandiaApi';

describe('tripFromApi', () => {
  it('da el mismo viaje y las mismas rutas que el fixture del cliente', () => {
    const { trip, geometries } = tripFromApi(islandiaTripView, islandiaTripGeometry);

    expect(trip.title).toBe(islandia.title);
    expect(trip.startDate).toBe(islandia.startDate);
    // Los ids de capítulo son UUID en la API y legibles en el fixture: no se comparan.
    const withoutChapter = (stops: typeof trip.stops) => stops.map(({ chapterId: _chapterId, ...rest }) => rest);
    expect(withoutChapter(trip.stops)).toEqual(withoutChapter(islandia.stops));
    expect(trip.chapters.map((chapter) => chapter.title)).toEqual(islandia.chapters.map((c) => c.title));
    expect(geometries).toEqual(islandiaGeometries);
  });

  it('usa el slug como id de parada, no el UUID', () => {
    const { trip } = tripFromApi(islandiaTripView, islandiaTripGeometry);

    expect(trip.stops[0]?.id).toBe('keflavik');
    expect(trip.stops.some((stop) => stop.id.includes('-') && stop.id.length === 36)).toBe(false);
  });

  it('rechaza una geometría que llega a una parada que no existe', () => {
    const [first] = islandiaTripGeometry.features;
    if (first === undefined) throw new Error('El fixture no tiene tramos.');
    const broken = {
      ...islandiaTripGeometry,
      features: [{ ...first, properties: { ...first.properties, stopId: 'otra' } }],
    };

    expect(() => tripFromApi(islandiaTripView, broken)).toThrow(TripDataError);
  });

  it('valida el itinerario con el esquema del cliente', () => {
    const view: TripView = { ...islandiaTripView, title: '' };

    expect(() => tripFromApi(view, islandiaTripGeometry)).toThrow(TripDataError);
  });
});
