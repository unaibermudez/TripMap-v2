import seed from '../../../api/src/main/resources/seed/islandia-2026.json' with { type: 'json' };
import type { TripGeometry, TripView } from '../api/client';

/**
 * Lo que respondería la API para Islandia, construido desde el mismo fichero
 * con el que arranca el servidor (`seed/islandia-2026.json`). Solo para tests
 * y para el e2e, que simula la API. Los ids de capítulo, que el servidor
 * asigna al insertar, aquí salen de su posición.
 */
export const islandiaTripView: TripView = {
  id: '00000000-0000-4000-8000-000000000a01',
  slug: seed.trip.slug,
  title: seed.trip.title,
  description: seed.trip.description,
  kind: 'JOURNEY',
  startDate: seed.trip.startDate,
  visibility: 'PUBLIC',
  featured: seed.trip.featured,
  version: 0,
  itinerary: {
    chapters: seed.itinerary.chapters.map((chapter, index) => ({
      id: `00000000-0000-4000-8000-0000000000c${index}`,
      title: chapter.title,
      subtitle: chapter.subtitle,
      color: chapter.color,
      stops: chapter.stops.map((stop) => ({
        id: stop.id,
        slug: stop.slug,
        name: stop.name,
        title: stop.title,
        country: stop.country,
        coords: stop.coords,
        dayStart: stop.dayStart,
        dayEnd: stop.dayEnd,
        body: stop.body,
        arrivalMode: stop.arrivalMode as TripView['itinerary']['chapters'][number]['stops'][number]['arrivalMode'],
        arrivalVia: stop.arrivalVia,
        photos: stop.photos,
      })),
    })),
  },
};

export const islandiaTripGeometry: TripGeometry = {
  type: 'FeatureCollection',
  features: seed.geometries.map((road) => ({
    type: 'Feature',
    properties: { stopId: road.stopId, source: road.source as 'OSRM' },
    geometry: { type: 'LineString', coordinates: road.coordinates },
  })),
};
