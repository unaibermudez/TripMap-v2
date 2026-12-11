import type { Position } from 'geojson';
import { loadTrip } from '@/lib/loader';
import type { GeometryTable } from '@/lib/route';
import geometriesJson from '@/fixtures/islandia-geometries.json';
import { islandiaInput } from '@/fixtures/islandia-input';

/** El viaje ya validado, como lo devolverá la API en 0.5. */
export const islandia = loadTrip(islandiaInput);

/** Rutas de carretera por parada de llegada, como las devolverá `/geometry`. */
export const islandiaGeometries: GeometryTable = geometriesJson as Record<string, Position[]>;
