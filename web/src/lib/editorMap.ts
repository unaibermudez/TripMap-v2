import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { LABEL_FONT_STACK, type MapPalette } from '@/lib/basemap';
import type { Draft } from '@/lib/editor';
import type { LayerSpec } from '@/lib/mapLayers';

export const EDITOR_SOURCE_STOPS = 'editor-stops';
export const EDITOR_SOURCE_LEGS = 'editor-legs';

export const EDITOR_LAYER = {
  casing: 'editor-legs-casing',
  legs: 'editor-legs-line',
  halo: 'editor-stop-halo',
  stops: 'editor-stops-circle',
  numbers: 'editor-stops-number',
} as const;

/** Las capas que responden al clic: elegir una parada. */
export const EDITOR_STOP_LAYER_IDS: readonly string[] = [EDITOR_LAYER.stops, EDITOR_LAYER.halo];

export interface EditorStopProperties {
  id: string;
  /** Número de la parada en todo el viaje, contando también las que aún no tienen coordenadas. */
  number: number;
  color: string;
  selected: boolean;
}

export interface EditorLegProperties {
  color: string;
}

/** `[lng, lat]` finitos y dentro de rango: lo que una parada necesita para dibujarse. */
export function hasValidCoords(coords: readonly number[]): coords is [number, number] {
  const [lng, lat] = coords;
  return (
    coords.length === 2 &&
    lng !== undefined &&
    lat !== undefined &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/** Redondea a 5 decimales (~1 m) y normaliza la longitud si el mapa se ha dado la vuelta al mundo. */
export function roundCoords(lng: number, lat: number): [number, number] {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  return [round(wrapped), round(lat)];
}

function placedStops(draft: Draft) {
  const placed: { id: string; number: number; color: string; coords: [number, number] }[] = [];
  let number = 0;
  for (const chapter of draft.chapters) {
    for (const stop of chapter.stops) {
      number += 1;
      if (hasValidCoords(stop.coords)) {
        placed.push({ id: stop.id, number, color: chapter.color, coords: stop.coords });
      }
    }
  }
  return placed;
}

/** Las paradas del borrador con coordenadas válidas, como puntos. */
export function editorStops(
  draft: Draft,
  selectedId: string | null,
): FeatureCollection<Point, EditorStopProperties> {
  return {
    type: 'FeatureCollection',
    features: placedStops(draft).map(({ id, number, color, coords }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: coords },
      properties: { id, number, color, selected: id === selectedId },
    })),
  };
}

/**
 * Un tramo recto entre cada par de paradas consecutivas que tienen
 * coordenadas, con el color del capítulo de la de llegada. Una parada sin
 * coordenadas no rompe la línea: se salta.
 */
export function editorLegs(draft: Draft): FeatureCollection<LineString, EditorLegProperties> {
  const placed = placedStops(draft);
  const features: Feature<LineString, EditorLegProperties>[] = [];
  for (let i = 1; i < placed.length; i++) {
    const from = placed[i - 1];
    const to = placed[i];
    if (from === undefined || to === undefined) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [from.coords, to.coords] },
      properties: { color: to.color },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** `[oeste, sur, este, norte]` de las paradas colocadas; `null` si no hay ninguna. */
export function editorBounds(draft: Draft): [number, number, number, number] | null {
  const placed = placedStops(draft);
  const [first] = placed;
  if (first === undefined) return null;
  const bounds: [number, number, number, number] = [...first.coords, ...first.coords];
  for (const { coords: [lng, lat] } of placed) {
    bounds[0] = Math.min(bounds[0], lng);
    bounds[1] = Math.min(bounds[1], lat);
    bounds[2] = Math.max(bounds[2], lng);
    bounds[3] = Math.max(bounds[3], lat);
  }
  return bounds;
}

/** Las coordenadas válidas de la parada, o `null` si no existe o aún no está colocada. */
export function stopCoordsOf(draft: Draft, stopId: string | null): [number, number] | null {
  if (stopId === null) return null;
  for (const chapter of draft.chapters) {
    const stop = chapter.stops.find((candidate) => candidate.id === stopId);
    if (stop !== undefined) return hasValidCoords(stop.coords) ? stop.coords : null;
  }
  return null;
}

/**
 * La parada que recibiría un clic en el mapa: la seleccionada si aún no tiene
 * coordenadas, o si se ha pedido moverla. Con coordenadas y sin pedirlo, ninguna:
 * un clic suelto (o un doble clic para hacer zoom) no la desplaza.
 */
export function placementTarget(draft: Draft, selectedStopId: string | null, placing: boolean): string | null {
  if (selectedStopId === null) return null;
  const exists = draft.chapters.some((chapter) => chapter.stops.some((stop) => stop.id === selectedStopId));
  if (!exists) return null;
  return placing || stopCoordsOf(draft, selectedStopId) === null ? selectedStopId : null;
}

/** `id` de la parada que lleva un feature del mapa; MapLibre entrega las propiedades sin tipar. */
export function stopIdOf(properties: unknown): string | null {
  if (typeof properties !== 'object' || properties === null || !('id' in properties)) return null;
  const id: unknown = properties.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

/** Capas del editor: ruta con casing, halo de la seleccionada, círculos y número. */
export function editorLayers(palette: MapPalette): LayerSpec[] {
  const color = (): ['get', string] => ['get', 'color'];
  return [
    {
      id: EDITOR_LAYER.casing,
      type: 'line',
      source: EDITOR_SOURCE_LEGS,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': palette.casing, 'line-width': 6 },
    },
    {
      id: EDITOR_LAYER.legs,
      type: 'line',
      source: EDITOR_SOURCE_LEGS,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color(), 'line-width': 3 },
    },
    {
      id: EDITOR_LAYER.halo,
      type: 'circle',
      source: EDITOR_SOURCE_STOPS,
      filter: ['==', ['get', 'selected'], true],
      paint: {
        'circle-radius': 17,
        'circle-opacity': 0,
        'circle-stroke-color': color(),
        'circle-stroke-width': 2,
        'circle-stroke-opacity': 0.85,
      },
    },
    {
      id: EDITOR_LAYER.stops,
      type: 'circle',
      source: EDITOR_SOURCE_STOPS,
      paint: {
        'circle-radius': ['case', ['get', 'selected'], 12, 10],
        'circle-color': color(),
        'circle-stroke-color': palette.stopStroke,
        'circle-stroke-width': ['case', ['get', 'selected'], 3, 2],
      },
    },
    {
      id: EDITOR_LAYER.numbers,
      type: 'symbol',
      source: EDITOR_SOURCE_STOPS,
      layout: {
        'text-field': ['to-string', ['get', 'number']],
        'text-font': [...LABEL_FONT_STACK],
        'text-size': 12,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#FFFFFF' },
    },
  ];
}
