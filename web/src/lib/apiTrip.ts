import type { Position } from 'geojson';
import type { TripGeometry, TripView } from '@/api/client';
import type { ItineraryDocument } from '@/lib/editor';
import { roadMeters } from '@/lib/distances';
import { loadTrip, TripDataError } from '@/lib/loader';
import { isArcMode, type GeometryTable } from '@/lib/route';
import type { Trip, TripInput } from '@/lib/schema';

export interface LoadedTrip {
  trip: Trip;
  geometries: GeometryTable;
  /** Metros por carretera del tramo que llega a cada parada, donde se saben. */
  distances: Record<string, number>;
  /** De un viaje hecho, la copia no se lleva ni las fotos ni el relato. */
  kind: TripView['kind'];
}

interface TripHeader {
  title: string;
  description: string | null;
  startDate: string | null;
}

/**
 * El documento del itinerario en el formato de entrada del visor. El cliente
 * identifica las paradas por su `slug` (es lo que lleva `?stop=`), así que el
 * `slug` pasa a ser el `id`; `slugById` sirve para reindexar la geometría. Los
 * `null` de la API son campos ausentes para el esquema del cliente.
 */
function viewerInput({ title, description, startDate }: TripHeader, itinerary: ItineraryDocument): { input: TripInput; slugById: Map<string, string> } {
  const slugById = new Map<string, string>();
  const input: TripInput = {
    title,
    // La descripción del viaje es el resumen de la portada.
    ...(description === null || description.trim() === '' ? {} : { summary: description }),
    ...(startDate === null ? {} : { startDate }),
    chapters: itinerary.chapters.map((chapter) => ({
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
  return { input, slugById };
}

/** Pasa la respuesta pública de la API al modelo del visor, que además valida el resultado. */
export function tripFromApi(view: TripView, geometry: TripGeometry): LoadedTrip {
  const { input, slugById } = viewerInput(view, view.itinerary);
  return { trip: loadTrip(input), geometries: geometryTable(geometry, slugById), distances: distanceTable(geometry, view.itinerary, slugById), kind: view.kind };
}

/** La geometría de la API, indexada por el slug de la parada de llegada. */
function geometryTable(geometry: TripGeometry, slugById: ReadonlyMap<string, string>): GeometryTable {
  const geometries: GeometryTable = {};
  for (const feature of geometry.features) {
    const slug = slugById.get(feature.properties.stopId);
    if (slug === undefined) {
      throw new TripDataError(`La geometría llega a una parada desconocida (${feature.properties.stopId}).`);
    }
    geometries[slug] = feature.geometry.coordinates.map((position): Position => position);
  }
  return geometries;
}

/**
 * El viaje del dueño, leído de los endpoints privados, en el modelo del visor.
 * Va sin geometrías de carretera: cada tramo cae a su spline o a su arco.
 * Un itinerario sin paradas aún no se puede ver y da `null`.
 */
export function tripFromItinerary(header: TripHeader, itinerary: ItineraryDocument, geometry: TripGeometry): LoadedTrip | null {
  if (itinerary.chapters.every((chapter) => chapter.stops.length === 0)) return null;
  const { input, slugById } = viewerInput(header, itinerary);
  return { trip: loadTrip(input), geometries: geometryTable(geometry, slugById), distances: distanceTable(geometry, itinerary, slugById), kind: 'JOURNEY' };
}

function distanceTable(
  geometry: TripGeometry,
  itinerary: ItineraryDocument,
  slugById: ReadonlyMap<string, string>,
): Record<string, number> {
  const arcStopIds = new Set(
    itinerary.chapters.flatMap((chapter) => chapter.stops).filter((stop) => isArcMode(stop.arrivalMode)).map((stop) => stop.id),
  );
  const distances: Record<string, number> = {};
  for (const [stopId, distanceM] of Object.entries(roadMeters(geometry, arcStopIds))) {
    const slug = slugById.get(stopId);
    if (slug !== undefined) distances[slug] = distanceM;
  }
  return distances;
}
