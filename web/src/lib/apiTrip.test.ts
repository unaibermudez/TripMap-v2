import { describe, expect, it } from 'vitest';
import type { TripView } from '@/api/client';
import { tripFromApi, tripFromItinerary } from '@/lib/apiTrip';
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

const noRoads = { type: 'FeatureCollection' as const, features: [] };

describe('tripFromItinerary', () => {
  it('da el mismo viaje y la misma geometría que la vista pública', () => {
    const loaded = tripFromItinerary({ title: islandiaTripView.title, description: islandiaTripView.description, startDate: islandiaTripView.startDate }, islandiaTripView.itinerary, islandiaTripGeometry);

    expect(loaded?.trip).toEqual(tripFromApi(islandiaTripView, islandiaTripGeometry).trip);
    expect(loaded?.geometries).toEqual(tripFromApi(islandiaTripView, islandiaTripGeometry).geometries);
  });

  it('un itinerario sin paradas no se puede ver', () => {
    expect(tripFromItinerary({ title: 'Nuevo', description: null, startDate: null }, { chapters: [] }, noRoads)).toBeNull();
  });

  it('un itinerario sin fecha de inicio no la lleva', () => {
    const loaded = tripFromItinerary({ title: 'Itinerario', description: null, startDate: null }, islandiaTripView.itinerary, noRoads);
    expect(loaded?.trip.startDate).toBeUndefined();
  });
});

describe('resumen de la portada', () => {
  it('la descripción del viaje es su resumen, y vacía no hay resumen', () => {
    const header = { title: 'Islandia', startDate: null };
    expect(tripFromItinerary({ ...header, description: 'Once días.' }, islandiaTripView.itinerary, noRoads)?.trip.summary).toBe('Once días.');
    expect(tripFromItinerary({ ...header, description: '  ' }, islandiaTripView.itinerary, noRoads)?.trip.summary).toBeUndefined();
  });
});
