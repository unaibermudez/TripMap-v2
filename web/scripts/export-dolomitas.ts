/**
 * Genera la primera plantilla del catálogo, «Dolomitas en 5 días»
 * (`api/src/main/resources/seed/dolomitas-5-dias.json`): un itinerario sin
 * fechas y sin fotos. Los tramos llevan su carretera real, pedida a OSRM al
 * generar (hace falta red); sin ella el visor dibujaría curvas.
 * Pocas paradas y cuidadas: cada texto dice qué es el sitio y una cosa práctica
 * para ir. Los textos son informativos y están escritos aquí.
 *
 * Uso, desde `web/`: `npm run export:dolomitas`
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTrip } from '../src/lib/loader';
import type { TripInput } from '../src/lib/schema';

const SLUG = 'dolomitas-5-dias';
// El mismo namespace que Islandia: los ids salen de él y de `slug/parada`, así
// que son los mismos en cada ejecución y no chocan con los de otro viaje.
const NAMESPACE = '6f1c2f6e-3a42-5d8b-9d0e-7a1b4c5d6e7f';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../api/src/main/resources/seed/dolomitas-5-dias.json');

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

const DESCRIPTION =
  'Cinco días en coche por las Dolomitas, entre el Tirol del Sur y el Véneto: lagos de postal, las Tres Cimas, los pasos de la Sella y los prados de Alpe di Siusi, con noche en Cortina, Ortisei y Bolzano.';

const input: TripInput = {
  title: 'Dolomitas en 5 días',
  chapters: [
    {
      id: 'orientales',
      title: 'Dolomitas orientales',
      subtitle: 'Braies, las Tres Cimas y Cortina',
      color: '#E2B35C',
      stops: [
        {
          id: 'braies',
          name: 'Lago di Braies',
          title: 'El lago de color esmeralda',
          country: 'IT',
          coords: [12.0856, 46.6944],
          dayStart: 1,
          body: 'Lago alpino en el valle de Braies, en el Tirol del Sur, al pie de la Croda del Becco. Un camino llano de unos cuatro kilómetros lo rodea en una hora y media. En verano el acceso en coche suele estar regulado y los aparcamientos se llenan pronto: conviene llegar temprano o ir en autobús desde Dobbiaco.',
        },
        {
          id: 'tre-cime',
          name: 'Tre Cime di Lavaredo',
          title: 'Las tres torres',
          country: 'IT',
          coords: [12.3025, 46.6186],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Tres agujas de roca que son el símbolo de las Dolomitas. Desde el refugio Auronzo sale un circuito de unos diez kilómetros alrededor de ellas, con poco desnivel y vistas cambiantes. A la carretera de acceso desde Misurina se paga peaje, y a más de 2.300 metros hace frío aunque abajo haga calor.',
        },
        {
          id: 'cortina',
          name: "Cortina d'Ampezzo",
          title: 'La capital de las Dolomitas',
          country: 'IT',
          coords: [12.1357, 46.5405],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Valle amplio rodeado de cumbres, con un centro peatonal de tiendas y terrazas. Fue sede de los Juegos de Invierno de 1956 y, junto a Milán, de los de 2026. Buen sitio para dormir y cenar después de la ruta: hay mucha oferta y todo queda a pie.',
        },
      ],
    },
    {
      id: 'sella-gardena',
      title: 'Sella y Val Gardena',
      subtitle: 'Un paso de montaña y los prados de Siusi',
      color: '#8EC9D6',
      stops: [
        {
          id: 'pordoi',
          name: 'Passo Pordoi',
          title: 'El paso más alto',
          country: 'IT',
          coords: [11.8139, 46.4886],
          dayStart: 3,
          arrivalMode: 'car',
          body: 'Con 2.239 metros, es el paso de carretera más alto de las Dolomitas, entre Arabba y el valle de Fassa. Desde él, un teleférico sube al Sass Pordoi, a casi 2.950 metros, con vistas a todo el macizo de la Sella. Las curvas hasta aquí son muchas: cuenta con más tiempo del que marca el mapa.',
        },
        {
          id: 'ortisei',
          name: 'Ortisei',
          title: 'Entre tallistas de madera',
          country: 'IT',
          coords: [11.6717, 46.5746],
          dayStart: 3,
          dayEnd: 4,
          arrivalMode: 'car',
          body: 'Pueblo principal del Val Gardena, de tradición ladina y de talla de madera: en sus tiendas y talleres se venden figuras hechas a mano. Es una buena base para dormir, y desde aquí sale la telecabina a Alpe di Siusi, que evita subir en coche.',
        },
        {
          id: 'siusi',
          name: 'Alpe di Siusi',
          title: 'La pradera más alta de Europa',
          country: 'IT',
          coords: [11.615, 46.5435],
          dayStart: 4,
          arrivalMode: 'bus',
          body: 'Meseta de prados a unos 2.000 metros, considerada la mayor pradera alpina de altura de Europa, con el macizo del Sciliar al fondo. Los caminos son anchos y casi llanos, aptos para ir sin prisa. El tráfico privado está limitado durante el día, así que lo normal es subir en telecabina desde Ortisei.',
        },
      ],
    },
    {
      id: 'funes-bolzano',
      title: 'Funes y Bolzano',
      subtitle: 'Las Odle, un lago de colores y la capital',
      color: '#9DC88D',
      stops: [
        {
          id: 'funes',
          name: 'Val di Funes',
          title: 'Una iglesia frente a las Odle',
          country: 'IT',
          coords: [11.7195, 46.635],
          dayStart: 5,
          arrivalMode: 'car',
          body: 'Valle tranquilo de prados y granjas con las agujas de las Odle al fondo. La ermita de San Juan, en Ranui, pequeña y blanca delante de las cumbres, es una de las estampas más fotografiadas de la región. Hay un aparcamiento cerca; a primera hora, con luz baja, se ve sin gente.',
        },
        {
          id: 'carezza',
          name: 'Lago di Carezza',
          title: 'El lago arcoíris',
          country: 'IT',
          coords: [11.5766, 46.4093],
          dayStart: 5,
          arrivalMode: 'car',
          body: 'Lago pequeño de aguas verdes y azules bajo el Latemar, junto a la carretera entre Bolzano y el paso Costalunga. Se ve desde una pasarela de madera; no se puede entrar al agua. Es una parada corta, de media hora, que encaja de camino a Bolzano.',
        },
        {
          id: 'bolzano',
          name: 'Bolzano',
          title: 'Fin del viaje en la capital',
          country: 'IT',
          coords: [11.3548, 46.4983],
          dayStart: 5,
          arrivalMode: 'car',
          body: 'Capital del Tirol del Sur, entre viñedos y montañas, con una plaza central de soportales y un mercado de fruta. El Museo Arqueológico del Tirol del Sur guarda a Ötzi, la momia de un hombre que vivió hace unos 5.300 años y apareció en el hielo de un glaciar cercano. Hay tren a Verona y a Innsbruck.',
        },
      ],
    },
  ],
};

// Falla si la plantilla no cumple las reglas del loader.
const trip = loadTrip(input);

const OSRM = 'https://router.project-osrm.org/route/v1/driving';
// Metros mínimos entre puntos: la ruta completa de OSRM trae más detalle del que se ve.
const MIN_STEP_M = 25;

/** Distancia aproximada en metros entre dos posiciones `[lng, lat]`. */
function metres(a: number[], b: number[]): number {
  const dLat = ((b[1] ?? 0) - (a[1] ?? 0)) * 111_320;
  const dLng = ((b[0] ?? 0) - (a[0] ?? 0)) * 111_320 * Math.cos((((a[1] ?? 0) + (b[1] ?? 0)) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLng);
}

/** La carretera entre dos paradas, con los extremos clavados en sus coordenadas. */
async function roadBetween(from: number[], to: number[]): Promise<number[][]> {
  const url = `${OSRM}/${from.join(',')};${to.join(',')}?overview=full&geometries=geojson`;
  const response = await fetch(url, { headers: { 'User-Agent': 'tripmap-seed-export' } });
  if (!response.ok) throw new Error(`OSRM respondió ${response.status} para ${url}`);
  const body = (await response.json()) as { code: string; routes?: { geometry: { coordinates: number[][] } }[] };
  const line = body.routes?.[0]?.geometry.coordinates;
  if (body.code !== 'Ok' || line === undefined) throw new Error(`OSRM no encontró ruta para ${url}`);
  const kept = [from];
  for (const point of line.slice(1, -1)) {
    const last = kept[kept.length - 1];
    if (last !== undefined && metres(last, point) >= MIN_STEP_M) kept.push([Number(point[0]?.toFixed(5)), Number(point[1]?.toFixed(5))]);
  }
  kept.push(to);
  return kept;
}

const stops = input.chapters.flatMap((chapter) => chapter.stops);
const geometries: { stopId: string; source: 'OSRM'; coordinates: number[][] }[] = [];
for (let i = 1; i < stops.length; i++) {
  const previous = stops[i - 1];
  const stop = stops[i];
  if (previous === undefined || stop === undefined) continue;
  geometries.push({ stopId: uuidV5(`${SLUG}/${stop.id}`, NAMESPACE), source: 'OSRM', coordinates: await roadBetween(previous.coords, stop.coords) });
  // El servidor público de OSRM pide no pasar de una petición por segundo.
  await new Promise((resolve) => setTimeout(resolve, 1100));
}

const seed = {
  trip: { slug: SLUG, title: input.title, description: DESCRIPTION, kind: 'TEMPLATE', startDate: null, visibility: 'PUBLIC', featured: true },
  itinerary: {
    chapters: input.chapters.map((chapter) => ({
      title: chapter.title,
      subtitle: chapter.subtitle ?? null,
      color: chapter.color,
      stops: chapter.stops.map((stop) => ({
        id: uuidV5(`${SLUG}/${stop.id}`, NAMESPACE),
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
        photos: [],
      })),
    })),
  },
  geometries,
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(seed, null, 2)}\n`);
console.log(`${out}: ${trip.chapters.length} capítulos, ${trip.stops.length} paradas, ${geometries.length} tramos`);
