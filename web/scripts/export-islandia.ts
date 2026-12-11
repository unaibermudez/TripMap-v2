/**
 * Convierte el fixture de Islandia en el fichero que carga la API al arrancar
 * (`api/src/main/resources/seed/islandia-2026.json`): el documento del
 * itinerario, los metadatos del viaje y la geometría de cada tramo.
 *
 * Uso, desde `web/`: `npm run export:islandia`
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import geometries from '../src/fixtures/islandia-geometries.json' with { type: 'json' };
import { islandiaInput } from '../src/fixtures/islandia-input';
import { loadTrip } from '../src/lib/loader';

const SLUG = 'islandia-2026';
// Namespace fijo: los ids de parada salen de él y del id legible, así que son
// los mismos en cada ejecución y la carga es idempotente.
const NAMESPACE = '6f1c2f6e-3a42-5d8b-9d0e-7a1b4c5d6e7f';

const out = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../api/src/main/resources/seed/islandia-2026.json',
);

function uuidV5(name: string, namespace: string): string {
  const bytes = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(name)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

// Falla si el fixture no cumple las reglas del loader.
const trip = loadTrip(islandiaInput);

const stopId = (slug: string): string => uuidV5(`${SLUG}/${slug}`, NAMESPACE);

const itinerary = {
  chapters: islandiaInput.chapters.map((chapter) => ({
    title: chapter.title,
    subtitle: chapter.subtitle ?? null,
    color: chapter.color,
    stops: chapter.stops.map((stop) => ({
      id: stopId(stop.id),
      slug: stop.id,
      name: stop.name,
      title: stop.title,
      country: stop.country,
      coords: stop.coords,
      dayStart: stop.dayStart,
      dayEnd: stop.dayEnd ?? null,
      body: stop.body,
      arrivalMode: stop.arrivalMode ?? null,
      arrivalVia: stop.arrivalVia ?? [],
      photos: (stop.photos ?? []).map((photo) => ({
        src: photo.src,
        caption: photo.caption ?? null,
        date: photo.date ?? null,
        width: photo.width,
        height: photo.height,
        focus: photo.focus ?? null,
      })),
    })),
  })),
};

const table: Record<string, number[][]> = geometries;
const stopSlugs = new Set(trip.stops.map((stop) => stop.id));
const roads = Object.entries(table).map(([slug, coordinates]) => {
  if (!stopSlugs.has(slug)) throw new Error(`La geometría "${slug}" no corresponde a ninguna parada.`);
  return { stopId: stopId(slug), source: 'OSRM', coordinates };
});

const seed = {
  trip: {
    slug: SLUG,
    title: trip.title,
    kind: 'JOURNEY',
    startDate: trip.startDate ?? null,
    visibility: 'PUBLIC',
    featured: true,
  },
  itinerary,
  geometries: roads,
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(seed, null, 2)}\n`);
console.log(`${out}: ${trip.chapters.length} capítulos, ${trip.stops.length} paradas, ${roads.length} tramos`);
