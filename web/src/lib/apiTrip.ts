import type { Position } from 'geojson';
import type { TripGeometry, TripView } from '@/api/client';
import { loadTrip, TripDataError } from '@/lib/loader';
import type { GeometryTable } from '@/lib/route';
import type { Trip, TripInput } from '@/lib/schema';

export interface LoadedTrip {
  trip: Trip;
  geometries: GeometryTable;
}

/**
 * Pasa la respuesta de la API al modelo del visor. El cliente identifica las
 * paradas por su `slug` (es lo que lleva `?stop=`), así que el `slug` pasa a
 * ser el `id` y la geometría se reindexa por él. Los `null` de la API son
 * campos ausentes para el esquema del cliente, que además valida el resultado.
 */
export function tripFromApi(view: TripView, geometry: TripGeometry): LoadedTrip {
  const slugById = new Map<string, string>();
  const input: TripInput = {
    title: view.title,
    ...(view.startDate === null ? {} : { startDate: view.startDate }),
    chapters: view.itinerary.chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      ...(chapter.subtitle === null ? {} : { subtitle: chapter.subtitle }),
      color: chapter.color,
      stops: chapter.stops.map((stop) => {
        slugById.set(stop.id, stop.slug);
        const [lng, lat] = stop.coords;
        return {
          id: stop.slug,
          name: stop.name,
          country: stop.country,
          coords: [lng ?? Number.NaN, lat ?? Number.NaN],
          dayStart: stop.dayStart,
          ...(stop.dayEnd === null ? {} : { dayEnd: stop.dayEnd }),
          title: stop.title,
          body: stop.body,
          photos: stop.photos.map((photo) => ({
            src: photo.src,
            ...(photo.caption === null ? {} : { caption: photo.caption }),
            ...(photo.date === null ? {} : { date: photo.date }),
            width: photo.width,
            height: photo.height,
            ...(photo.focus === null ? {} : { focus: photo.focus }),
          })),
          ...(stop.arrivalMode === null ? {} : { arrivalMode: stop.arrivalMode }),
          arrivalVia: stop.arrivalVia.map(([vLng, vLat]) => [vLng ?? Number.NaN, vLat ?? Number.NaN]),
        };
      }),
    })),
  };

  const geometries: GeometryTable = {};
  for (const feature of geometry.features) {
    const slug = slugById.get(feature.properties.stopId);
    if (slug === undefined) {
      throw new TripDataError(`La geometría llega a una parada desconocida (${feature.properties.stopId}).`);
    }
    geometries[slug] = feature.geometry.coordinates.map((position): Position => position);
  }

  return { trip: loadTrip(input), geometries };
}
