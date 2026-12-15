/**
 * Genera la primera plantilla del catálogo, «Ring Road en 8 días»
 * (`api/src/main/resources/seed/ring-road-8-dias.json`): un itinerario sin
 * fechas, sin fotos y sin geometrías de carretera (el visor dibuja curvas).
 * Los textos son informativos y están escritos aquí; las posiciones de las
 * paradas que Islandia ya tiene son las mismas.
 *
 * Uso, desde `web/`: `npm run export:ring-road`
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTrip } from '../src/lib/loader';
import type { TripInput } from '../src/lib/schema';

const SLUG = 'ring-road-8-dias';
// El mismo namespace que Islandia: los ids salen de él y de `slug/parada`, así
// que son los mismos en cada ejecución y no chocan con los de otro viaje.
const NAMESPACE = '6f1c2f6e-3a42-5d8b-9d0e-7a1b4c5d6e7f';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../api/src/main/resources/seed/ring-road-8-dias.json');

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
  'La vuelta a Islandia por la carretera 1 en ocho días: el Círculo Dorado y la costa sur, los glaciares del sureste, Mývatn y Akureyri en el norte, y el regreso por el oeste.';

const input: TripInput = {
  title: 'Ring Road en 8 días',
  chapters: [
    {
      id: 'sur',
      title: 'Sur',
      subtitle: 'Del Círculo Dorado a Vík',
      color: '#E2B35C',
      stops: [
        {
          id: 'reikiavik',
          name: 'Reikiavik',
          title: 'Punto de partida',
          country: 'IS',
          coords: [-21.9328, 64.1461],
          dayStart: 1,
          body: 'La capital es la base natural para empezar: aquí se recoge el coche y se hace la primera compra. Desde Reikiavik sale la carretera 1, la Ring Road, que rodea la isla entera.',
        },
        {
          id: 'thingvellir',
          name: 'Þingvellir',
          title: 'Entre dos continentes',
          country: 'IS',
          coords: [-21.1171, 64.2659],
          dayStart: 1,
          arrivalMode: 'car',
          body: 'Parque nacional en el valle de una falla entre las placas norteamericana y euroasiática, a menos de una hora de Reikiavik. Es patrimonio de la humanidad de la UNESCO y el sitio del antiguo parlamento islandés.',
        },
        {
          id: 'gullfoss',
          name: 'Gullfoss',
          title: 'La cascada dorada',
          country: 'IS',
          coords: [-20.1243, 64.3251],
          dayStart: 1,
          arrivalMode: 'car',
          body: 'La cascada del río Hvítá cae en dos saltos hasta un cañón estrecho. Un sendero baja casi hasta el borde, y con helada el suelo resbala.',
        },
        {
          id: 'seljalandsfoss',
          name: 'Seljalandsfoss',
          title: 'La cascada que se rodea',
          country: 'IS',
          coords: [-19.9915, 63.6159],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Cae desde unos 60 metros y un sendero permite pasar por detrás del agua. El suelo está mojado casi siempre: conviene calzado con agarre y un chubasquero.',
        },
        {
          id: 'skogafoss',
          name: 'Skógafoss',
          title: 'Sesenta metros de agua',
          country: 'IS',
          coords: [-19.5126, 63.5296],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Una caída recta, ancha y fácil de ver desde el aparcamiento. Una escalera sube a un mirador, y desde allí empieza la ruta de senderismo de Fimmvörðuháls.',
        },
        {
          id: 'dyrholaey',
          name: 'Dyrhólaey',
          title: 'El arco sobre el mar',
          country: 'IS',
          coords: [-19.131, 63.4019],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Un promontorio de acantilados con un arco de roca por el que entra el Atlántico. A principios del verano anidan aquí los frailecillos y la subida puede cerrarse en la época de cría.',
        },
        {
          id: 'reynisfjara',
          name: 'Playa de Reynisfjara',
          title: 'Arena negra y columnas de basalto',
          country: 'IS',
          coords: [-19.0435, 63.4034],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Playa de arena negra con columnas de basalto y los farallones de Reynisdrangar en el mar. Las olas llegan de golpe y con mucha fuerza: no des la espalda al mar y no te acerques al agua.',
        },
        {
          id: 'vik',
          name: 'Vík',
          title: 'Noche en Vík í Mýrdal',
          country: 'IS',
          coords: [-19.0105, 63.419],
          dayStart: 2,
          arrivalMode: 'car',
          body: 'Uno de los pueblos más al sur de la isla, con una iglesia blanca de tejado rojo sobre una colina. Buen sitio para dormir y repostar antes del tramo largo hacia el este.',
        },
      ],
    },
    {
      id: 'sureste',
      title: 'Sureste',
      subtitle: 'Glaciares, lagunas y el este',
      color: '#8EC9D6',
      stops: [
        {
          id: 'svinafellsjokull',
          name: 'Glaciar Svínafellsjökull',
          title: 'Una lengua del Vatnajökull',
          country: 'IS',
          coords: [-16.878, 64.0006],
          dayStart: 3,
          arrivalMode: 'car',
          body: 'Una de las lenguas del Vatnajökull, el mayor glaciar de Islandia. Se mira desde el mirador; para pisar el hielo hace falta una excursión guiada con equipo.',
        },
        {
          id: 'jokulsarlon',
          name: 'Jökulsárlón',
          title: 'Icebergs en la laguna',
          country: 'IS',
          coords: [-16.1807, 64.0489],
          dayStart: 3,
          arrivalMode: 'car',
          body: 'Laguna glaciar donde flotan trozos de hielo desprendidos del glaciar Breiðamerkurjökull. Salen al mar por un canal corto y acaban varados en la playa de enfrente, conocida como Diamond Beach.',
        },
        {
          id: 'hofn',
          name: 'Höfn',
          title: 'Noche en Höfn',
          country: 'IS',
          coords: [-15.2029, 64.2631],
          dayStart: 3,
          dayEnd: 4,
          arrivalMode: 'car',
          body: 'Pueblo pesquero con vistas al glaciar al otro lado de la bahía. Es la parada más práctica para dormir en el sureste.',
        },
        {
          id: 'stokksnes',
          name: 'Stokksnes',
          title: 'Dunas negras y Vestrahorn',
          country: 'IS',
          coords: [-14.9802, 64.2502],
          dayStart: 4,
          arrivalMode: 'car',
          body: 'Península de dunas negras con la montaña Vestrahorn al fondo. El acceso es privado y se paga una entrada pequeña.',
        },
        {
          id: 'egilsstadir',
          name: 'Egilsstaðir',
          title: 'Capital del este',
          country: 'IS',
          coords: [-14.3948, 65.2669],
          dayStart: 4,
          arrivalMode: 'car',
          body: 'Pueblo junto al lago Lagarfljót y cruce de caminos entre los fiordos del este y el interior. Buen sitio para dormir antes de subir al norte.',
        },
      ],
    },
    {
      id: 'norte',
      title: 'Norte',
      subtitle: 'Dettifoss, Mývatn y Akureyri',
      color: '#9DC88D',
      stops: [
        {
          id: 'dettifoss',
          name: 'Dettifoss',
          title: 'La cascada más potente de Europa',
          country: 'IS',
          coords: [-16.3846, 65.8147],
          dayStart: 5,
          arrivalMode: 'car',
          body: 'En el cañón del Jökulsá á Fjöllum, se la considera la cascada de mayor caudal de Europa. Se puede ver desde las dos orillas del río, cada una con su aparcamiento y sus senderos.',
        },
        {
          id: 'myvatn',
          name: 'Lago Mývatn',
          title: 'Cráteres y fumarolas',
          country: 'IS',
          coords: [-16.8089, 65.6396],
          dayStart: 5,
          arrivalMode: 'car',
          body: 'Lago volcánico rodeado de pseudocráteres, campos de lava y zonas de vapor. Huele a azufre y el suelo de las zonas termales puede quemar: hay que seguir los senderos marcados.',
        },
        {
          id: 'godafoss',
          name: 'Goðafoss',
          title: 'La cascada de los dioses',
          country: 'IS',
          coords: [-17.5497, 65.6828],
          dayStart: 6,
          arrivalMode: 'car',
          body: 'Cascada ancha del río Skjálfandafljót, junto a la carretera 1 entre Mývatn y Akureyri. Según la saga, aquí se arrojaron las imágenes de los antiguos dioses cuando Islandia adoptó el cristianismo.',
        },
        {
          id: 'akureyri',
          name: 'Akureyri',
          title: 'Capital del norte',
          country: 'IS',
          coords: [-18.0894, 65.6809],
          dayStart: 6,
          arrivalMode: 'car',
          body: 'La ciudad más grande fuera del suroeste, al fondo de un fiordo largo. Tiene tiendas, restaurantes y un jardín botánico, y es buen sitio para reponer víveres.',
        },
      ],
    },
    {
      id: 'oeste',
      title: 'Oeste',
      subtitle: 'De Hvítserkur a Reikiavik',
      color: '#E8907A',
      stops: [
        {
          id: 'hvitserkur',
          name: 'Hvítserkur',
          title: 'Un troll en el agua',
          country: 'IS',
          coords: [-20.6371, 65.6023],
          dayStart: 7,
          arrivalMode: 'car',
          body: 'Roca de basalto en la costa de la península de Vatnsnes, a la que la tradición popular da forma de troll petrificado. Hay un mirador con aparcamiento y un sendero corto hasta la orilla.',
        },
        {
          id: 'borgarnes',
          name: 'Borgarnes',
          title: 'La última noche',
          country: 'IS',
          coords: [-21.9066, 64.5337],
          dayStart: 7,
          dayEnd: 8,
          arrivalMode: 'car',
          body: 'Pueblo junto a un fiordo, a poco más de una hora de Reikiavik. Es práctico para dormir la última noche sin madrugar demasiado.',
        },
        {
          id: 'reikiavik-regreso',
          name: 'Reikiavik',
          title: 'Vuelta a la capital',
          country: 'IS',
          coords: [-21.9328, 64.1461],
          dayStart: 8,
          arrivalMode: 'car',
          body: 'Se cierra el círculo donde empezó. Queda tiempo para pasear por el centro, ver la iglesia de Hallgrímskirkja y devolver el coche.',
        },
      ],
    },
  ],
};

// Falla si la plantilla no cumple las reglas del loader.
const trip = loadTrip(input);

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
  geometries: [],
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(seed, null, 2)}\n`);
console.log(`${out}: ${trip.chapters.length} capítulos, ${trip.stops.length} paradas`);
