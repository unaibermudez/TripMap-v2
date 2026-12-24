/**
 * Lo común a los itinerarios del catálogo: ids deterministas, carreteras de
 * OSRM, fotos y escritura de la semilla que carga la API al arrancar
 * (`api/src/main/resources/seed/<slug>.json`). Cada viaje tiene su fichero
 * `export-<viaje>.ts`, con los textos y las paradas.
 *
 * Las respuestas de OSRM se guardan en `node_modules/.cache/osrm`: regenerar un
 * viaje solo pide los tramos que han cambiado.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import credits from '../src/data/photo-credits.json' with { type: 'json' };
import { loadTrip } from '../src/lib/loader';
import { photoCaption, type TripCredits } from '../src/lib/photoCredits';
import type { TripInput } from '../src/lib/schema';

// El mismo namespace que Islandia: los ids salen de él y de `slug/parada`, así
// que son los mismos en cada ejecución y no chocan con los de otro viaje.
const NAMESPACE = '6f1c2f6e-3a42-5d8b-9d0e-7a1b4c5d6e7f';
const HERE = dirname(fileURLToPath(import.meta.url));
const SEEDS = resolve(HERE, '../../api/src/main/resources/seed');
const CACHE = resolve(HERE, '../node_modules/.cache/osrm');
const OSRM = 'https://router.project-osrm.org/route/v1/driving';
// Los modos que van por carretera; el visor dibuja los demás sin geometría.
const ROAD_MODES: ReadonlySet<string> = new Set(['car', 'bus']);

export interface Template {
  slug: string;
  /** Una o dos frases para la portada del viaje. */
  description: string;
  /** Sin fotos: las pone `exportTemplate` desde `src/data/photo-credits.json`. */
  itinerary: TripInput;
}

type Position = readonly number[];

interface Road {
  coordinates: number[][];
  distanceM: number;
  durationS: number;
}

export function uuidV5(name: string, namespace: string = NAMESPACE): string {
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

/** Metros de `p` al segmento `a`-`b`, en un plano local. */
function metresToSegment(p: Position, a: Position, b: Position): number {
  const kx = 111_320 * Math.cos(((p[1] ?? 0) * Math.PI) / 180);
  const ky = 111_320;
  const ax = ((a[0] ?? 0) - (p[0] ?? 0)) * kx;
  const ay = ((a[1] ?? 0) - (p[1] ?? 0)) * ky;
  const dx = ((b[0] ?? 0) - (a[0] ?? 0)) * kx;
  const dy = ((b[1] ?? 0) - (a[1] ?? 0)) * ky;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Douglas-Peucker: OSRM da un punto cada pocos metros y un tramo de 400 km pesaría cientos de kB. */
function simplify(line: readonly Position[], toleranceM: number): Position[] {
  const keep = new Set([0, line.length - 1]);
  const pending: [number, number][] = [[0, line.length - 1]];
  for (let span = pending.pop(); span !== undefined; span = pending.pop()) {
    const [from, to] = span;
    const a = line[from];
    const b = line[to];
    if (a === undefined || b === undefined) continue;
    let worst = 0;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const point = line[i];
      const off = point === undefined ? 0 : metresToSegment(point, a, b);
      if (off > worst) {
        worst = off;
        at = i;
      }
    }
    if (at > 0 && worst > toleranceM) {
      keep.add(at);
      pending.push([from, at], [at, to]);
    }
  }
  return line.filter((_, i) => keep.has(i));
}

let lastRequest = 0;

async function askOsrm(points: readonly Position[]): Promise<Road> {
  const path = points.map((point) => point.join(',')).join(';');
  const cached = resolve(CACHE, `${createHash('sha1').update(path).digest('hex')}.json`);
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, 'utf8')) as Road;

  // El servidor público de OSRM pide no pasar de una petición por segundo.
  await new Promise((done) => setTimeout(done, Math.max(0, lastRequest + 1100 - Date.now())));
  lastRequest = Date.now();
  const url = `${OSRM}/${path}?overview=full&geometries=geojson`;
  const response = await fetch(url, { headers: { 'User-Agent': 'tripmap-seed-export' } });
  if (!response.ok) throw new Error(`OSRM respondió ${response.status} para ${url}`);
  const body = (await response.json()) as {
    code: string;
    routes?: { distance: number; duration: number; geometry: { coordinates: number[][] } }[];
  };
  const route = body.routes?.[0];
  if (body.code !== 'Ok' || route === undefined) throw new Error(`OSRM no encontró ruta para ${url}`);
  const road = { coordinates: route.geometry.coordinates, distanceM: route.distance, durationS: route.duration };
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cached, JSON.stringify(road));
  return road;
}

/** La carretera entre dos paradas, con los extremos clavados en sus coordenadas. */
async function roadBetween(points: readonly Position[]): Promise<Road> {
  const road = await askOsrm(points);
  const toleranceM = road.distanceM > 60_000 ? 35 : 8;
  const inner = simplify(road.coordinates, toleranceM)
    .slice(1, -1)
    .map((point) => [Number(point[0]?.toFixed(5)), Number(point[1]?.toFixed(5))]);
  return { ...road, coordinates: [[...(points[0] ?? [])], ...inner, [...(points[points.length - 1] ?? [])]] };
}

export async function exportTemplate({ slug, description, itinerary }: Template): Promise<void> {
  // Falla si el itinerario no cumple las reglas del loader.
  const trip = loadTrip({ ...itinerary, summary: description });
  const photos = (credits as TripCredits[]).find((entry) => entry.trip === slug)?.photos ?? [];
  for (const { stop, place } of photos) {
    const found = trip.stops.find(({ id }) => id === stop);
    if (found?.name !== place) throw new Error(`Los créditos hablan de "${stop}" (${place}), que no está en ${slug}.`);
  }

  const geometries: { stopId: string; source: 'OSRM'; coordinates: number[][] }[] = [];
  for (const [i, stop] of trip.stops.entries()) {
    const previous = trip.stops[i - 1];
    if (previous === undefined) continue;
    const label = `día ${stop.dayStart}: ${previous.name} > ${stop.name} (${stop.arrivalMode})`;
    if (!ROAD_MODES.has(stop.arrivalMode ?? '')) {
      console.log(label);
      continue;
    }
    // Tras una caminata se vuelve por el sendero hasta el coche, que espera en el primer punto de paso:
    // la carretera se pide desde ahí y no desde la cumbre.
    const onFoot = previous.arrivalMode === 'foot' && stop.arrivalVia.length > 0;
    const road = await roadBetween([...(onFoot ? [] : [previous.coords]), ...stop.arrivalVia, stop.coords]);
    if (onFoot) road.coordinates.unshift([...previous.coords]);
    geometries.push({ stopId: uuidV5(`${slug}/${stop.id}`), source: 'OSRM', coordinates: road.coordinates });
    console.log(`${label}: ${Math.round(road.distanceM / 1000)} km, ${(road.durationS / 3600).toFixed(1)} h, ${road.coordinates.length} puntos`);
  }

  const seed = {
    trip: { slug, title: trip.title, description, kind: 'TEMPLATE', startDate: null, visibility: 'PUBLIC', featured: true },
    itinerary: {
      chapters: trip.chapters.map((chapter) => ({
        title: chapter.title,
        subtitle: chapter.subtitle ?? null,
        color: chapter.color,
        stops: trip.stops
          .filter((stop) => stop.chapterId === chapter.id)
          .map((stop) => ({
            id: uuidV5(`${slug}/${stop.id}`),
            slug: stop.id,
            name: stop.name,
            title: stop.title,
            country: stop.country,
            coords: stop.coords,
            dayStart: stop.dayStart,
            dayEnd: stop.dayEnd ?? null,
            body: stop.body,
            arrivalMode: stop.arrivalMode ?? null,
            arrivalVia: stop.arrivalVia,
            photos: photos
              .filter((photo) => photo.stop === stop.id)
              .map((photo) => ({
                src: `/media/${photo.id}/large`,
                caption: photoCaption(photo),
                date: null,
                width: photo.width,
                height: photo.height,
                focus: photo.focus ?? null,
              })),
          })),
      })),
    },
    geometries,
  };

  mkdirSync(SEEDS, { recursive: true });
  const out = resolve(SEEDS, `${slug}.json`);
  // Un par de coordenadas por línea haría el fichero ilegible y tres veces mayor.
  const { geometries: lines, ...rest } = seed;
  const head = JSON.stringify(rest, null, 2).slice(0, -2);
  writeFileSync(out, `${head},\n  "geometries": [\n${lines.map((line) => `    ${JSON.stringify(line)}`).join(',\n')}\n  ]\n}\n`);
  console.log(`${out}: ${trip.chapters.length} capítulos, ${trip.stops.length} paradas, ${geometries.length} tramos, ${photos.length} fotos`);
}

/** Los párrafos de una parada, separados por la línea en blanco que espera el visor. */
export function paragraphs(...texts: string[]): string {
  return texts.join('\n\n');
}
