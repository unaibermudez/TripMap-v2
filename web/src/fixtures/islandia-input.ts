import type { TripInput } from '@/lib/schema';

/**
 * El viaje a Islandia (29 abr a 9 may 2026) en la forma del documento del
 * itinerario: paradas anidadas en capítulos, tramos como llegada y días
 * relativos. Convertido de `src/data` de la v1. Es un fixture de cliente
 * mientras el visor no lee la API.
 */
export const islandiaInput: TripInput = {
  "title": "Islandia",
  "startDate": "2026-04-29",
  "chapters": [
    {
      "id": "circulo-dorado",
      "title": "Círculo Dorado",
      "subtitle": "De Keflavík a Gullfoss, con noche en el camping",
      "color": "#E2B35C",
      "stops": [
        {
          "id": "keflavik",
          "name": "Aeropuerto de Keflavík",
          "country": "IS",
          "coords": [
            -22.5442,
            63.9731
          ],
          "dayStart": 1,
          "title": "Aterrizamos y recogemos el coche",
          "body": "El vuelo llega a Keflavík hacia las cinco de la tarde. El aeropuerto está\na unos cincuenta minutos de Reikiavik y es la puerta de entrada de casi\ntodos los viajes a la isla, así que lo primero es ir a por el coche de\nalquiler.\n\nNos dan un Jeep blanco con tienda de techo: va a ser a la vez transporte y\ncama durante todo el viaje. Cargamos el equipaje, ajustamos los espejos y\nsalimos del aparcamiento con el cielo cubierto y muchas ganas de ver\nalgo que no sea asfalto.",
          "photos": [
            {
              "src": "/photos/islandia/keflavik-1.jpg",
              "caption": "El Jeep con tienda de techo, recién recogido en el aeropuerto",
              "date": "2026-04-29",
              "width": 900,
              "height": 1600,
              "focus": "50% 62%"
            }
          ]
        },
        {
          "id": "hveragerdi",
          "name": "Camping de Hveragerði",
          "country": "IS",
          "coords": [
            -21.1814,
            63.9991
          ],
          "dayStart": 1,
          "dayEnd": 2,
          "title": "La primera noche, en el pueblo de los invernaderos",
          "body": "Dejamos atrás la ciudad y la carretera se va quedando sola. En pocos\nkilómetros el paisaje cambia: lava cubierta de musgo, montañas oscuras\ncon manchas de nieve y un cielo bajo que lo tiñe todo de gris. Hacia las\nocho de la tarde llegamos al camping de Hveragerði, un pueblo famoso por\nsus invernaderos calentados con agua geotérmica.\n\nCenamos, montamos la tienda sobre el coche y a dormir. Por la mañana el\ncamping amanece frío y silencioso, con los árboles todavía sin hojas y el\nJeep sobre la grava negra. Empieza el primer día de ruta de verdad.",
          "photos": [
            {
              "src": "/photos/islandia/hveragerdi-1.jpg",
              "caption": "Salimos de la ciudad: carretera, lava y montañas con nieve",
              "date": "2026-04-29",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/hveragerdi-2.jpg",
              "caption": "Amanecer en el camping, con el Jeep entre los árboles pelados",
              "date": "2026-04-30",
              "width": 900,
              "height": 1600,
              "focus": "50% 62%"
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "kerid",
          "name": "Cráter Kerið",
          "country": "IS",
          "coords": [
            -20.8874,
            64.0415
          ],
          "dayStart": 2,
          "title": "Un lago turquesa dentro de un volcán",
          "body": "La primera parada del día es Kerið, un cráter volcánico con un lago en el\nfondo. Lo que más impresiona es el color: la roca y la tierra de las\nparedes son de un rojo intenso, el musgo pone manchas de verde y el agua\nes de un turquesa casi irreal contra el cielo gris.\n\nSe puede rodear el borde por un sendero y bajar hasta la orilla. Desde\narriba se aprecia bien el tamaño del cráter, y desde el otro lado se ve\nel aparcamiento diminuto y la llanura que se extiende hasta las montañas.",
          "photos": [
            {
              "src": "/photos/islandia/kerid-1.jpg",
              "caption": "El lago verde del fondo, rodeado de tierra roja",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/kerid-2.jpg",
              "caption": "El cráter visto desde el borde, con la llanura al fondo",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "thingvellir",
          "name": "Þingvellir",
          "country": "IS",
          "coords": [
            -21.1171,
            64.2659
          ],
          "dayStart": 2,
          "title": "Caminando entre dos continentes",
          "body": "Más carretera, ahora con una montaña nevada que va creciendo en el\nparabrisas, hasta llegar al parque nacional de Þingvellir. Aquí la corteza\nterrestre se está abriendo: las placas de Norteamérica y Eurasia se\nseparan unos centímetros al año y han dejado una falla enorme que se\nrecorre a pie. Es también el lugar donde se reunió el primer parlamento\nde Islandia, hace más de mil años.\n\nVemos la cascada de Öxarárfoss cayendo contra un muro de basalto negro y\npaseamos por la zona: la pequeña iglesia de madera con su torre\npuntiaguda, el río Öxará serpenteando entre la hierba seca y las\nmontañas nevadas al fondo. Para comer improvisamos un picnic en una\ncabaña de madera con vistas, que no podía ser más islandesa.",
          "photos": [
            {
              "src": "/photos/islandia/thingvellir-1.jpg",
              "caption": "Camino al parque, con la montaña nevada de frente",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/thingvellir-2.jpg",
              "caption": "La cascada de Öxarárfoss contra la pared de basalto",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/thingvellir-3.jpg",
              "caption": "La falla entre placas, con el lago y las montañas detrás",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/thingvellir-4.jpg",
              "caption": "La pequeña iglesia de Þingvellir",
              "date": "2026-04-30",
              "width": 900,
              "height": 1600,
              "focus": "50% 40%"
            },
            {
              "src": "/photos/islandia/thingvellir-5.jpg",
              "caption": "El río Öxará cruzando la llanura",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/thingvellir-6.jpg",
              "caption": "Picnic en una cabaña de madera frente a las montañas",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "gullfoss",
          "name": "Gullfoss",
          "country": "IS",
          "coords": [
            -20.1243,
            64.3251
          ],
          "dayStart": 2,
          "title": "La cascada gigante",
          "body": "Gullfoss, la \"cascada dorada\", es la gran parada del Círculo Dorado. El\nrío Hvítá se precipita en dos saltos y desaparece en un cañón estrecho\ndel que sube una nube de agua pulverizada que lo moja todo alrededor.\n\nCon el deshielo de primavera lleva muchísima agua y el ruido se oye mucho\nantes de verla. En los bordes del cañón todavía queda hielo y escarcha,\ny el aire es tan frío y húmedo que no apetece quedarse quieto, pero\ncuesta irse.",
          "photos": [
            {
              "src": "/photos/islandia/gullfoss-1.jpg",
              "caption": "El agua cayendo en el primer salto",
              "date": "2026-04-30",
              "width": 900,
              "height": 1600,
              "focus": "50% 55%"
            },
            {
              "src": "/photos/islandia/gullfoss-2.jpg",
              "caption": "La nube de agua del cañón, con hielo en el borde",
              "date": "2026-04-30",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "uthlid",
          "name": "Camping de Úthlíð",
          "country": "IS",
          "coords": [
            -20.4437,
            64.2792
          ],
          "dayStart": 2,
          "dayEnd": 3,
          "title": "Un baño caliente a cero grados",
          "body": "Pasamos la noche en el camping de Úthlíð, un poco al sur de Gullfoss, en\nplena llanura. Por la mañana el termómetro marca cero grados y la\nsensación térmica es de cuatro bajo cero, pero hace sol y el cielo está\nlimpio: ni frío ni calor, lo justo para salir de la tienda con ganas.\n\nEl camping tiene un jacuzzi exterior alimentado con agua geotérmica y\nno lo desaprovechamos. Bañarse en agua caliente con el aire helado y la\nllanura entera a los pies es de los mejores planes posibles para empezar\nel día antes de poner rumbo a la costa sur.",
          "photos": [
            {
              "src": "/photos/islandia/uthlid-1.jpg",
              "caption": "Cero grados a las ocho y media de la mañana",
              "date": "2026-05-01",
              "width": 739,
              "height": 1600,
              "focus": "50% 22%"
            },
            {
              "src": "/photos/islandia/uthlid-2.jpg",
              "caption": "El jacuzzi del camping, con la llanura detrás",
              "date": "2026-05-01",
              "width": 900,
              "height": 1600,
              "focus": "50% 66%"
            }
          ],
          "arrivalMode": "car"
        }
      ]
    },
    {
      "id": "costa-sur",
      "title": "Costa Sur",
      "subtitle": "Cascadas, playas negras y cañones camino de Vík",
      "color": "#8EC9D6",
      "stops": [
        {
          "id": "seljalandsfoss",
          "name": "Seljalandsfoss",
          "country": "IS",
          "coords": [
            -19.9915,
            63.6159
          ],
          "dayStart": 3,
          "title": "La primera cascada de la costa sur",
          "body": "Bajamos por la Ruta 1 hasta Seljalandsfoss, una de las cascadas más\nfotografiadas del país. Cae en vertical desde un acantilado y se ve\ndesde la misma carretera, con un sendero que se acerca hasta el pie del\nsalto.\n\nEs la primera parada de la costa sur, que se va a ir llenando de\ncascadas, playas negras y glaciares a medida que avancemos hacia el este.\nAquí el sol ya brilla fuerte y el cielo es azul, un cambio total respecto\nal gris del día anterior.",
          "photos": [
            {
              "src": "/photos/islandia/seljalandsfoss-1.jpg",
              "caption": "La caída de Seljalandsfoss contra un cielo azul",
              "date": "2026-05-01",
              "width": 900,
              "height": 1600,
              "focus": "50% 45%"
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "skogafoss",
          "name": "Skógafoss",
          "country": "IS",
          "coords": [
            -19.5126,
            63.5296
          ],
          "dayStart": 3,
          "title": "Una cascada con arcoíris",
          "body": "Skógafoss es una de las grandes cascadas de Islandia: un muro de agua de\nunos sesenta metros de alto que cae de golpe sobre un llano de piedras.\nDesde lejos se ve pequeña por las personas que hay al pie, y solo al\nacercarse se entiende su escala.\n\nCon el sol de la tarde la bruma que levanta forma un arcoíris casi\npermanente en la base. Hay que acercarse para verlo bien, aunque eso\nsignifique acabar con la cámara y la chaqueta empapadas.",
          "photos": [
            {
              "src": "/photos/islandia/skogafoss-1.jpg",
              "caption": "Skógafoss desde lejos, con la gente al pie",
              "date": "2026-05-01",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/skogafoss-2.jpg",
              "caption": "El arcoíris en la base de la cascada",
              "date": "2026-05-01",
              "width": 1280,
              "height": 1600,
              "focus": "50% 40%"
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "solheimajokull",
          "name": "Glaciar Sólheimajökull",
          "country": "IS",
          "coords": [
            -19.3601,
            63.5338
          ],
          "dayStart": 3,
          "title": "La lengua de hielo cerca de Vík",
          "body": "Cerca de Vík nos desviamos para ver el glaciar Sólheimajökull, una\nlengua de hielo que baja desde el casquete de Mýrdalsjökull hasta un\npequeño lago de color gris.\n\nEl hielo no es del todo blanco: está rayado de negro por la ceniza de\nerupciones antiguas, lo que le da un aspecto de piedra veteada. Con el\nsol de la tarde y las montañas nevadas detrás, es un buen final para el\ntercer día de viaje.",
          "photos": [
            {
              "src": "/photos/islandia/solheimajokull-1.jpg",
              "caption": "El frente del glaciar sobre el lago, rayado de ceniza",
              "date": "2026-05-01",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "dyrholaey",
          "name": "Dyrhólaey",
          "country": "IS",
          "coords": [
            -19.131,
            63.4019
          ],
          "dayStart": 3,
          "title": "Un promontorio con vistas a la playa negra",
          "body": "Después del glaciar subimos a Dyrhólaey, un promontorio de roca volcánica\nque se adentra en el mar. Desde arriba se ve toda la costa: una playa de\narena negra que se pierde en la distancia, con las olas rompiendo en una\nlínea blanca y, al fondo, los acantilados.\n\nEn lo alto está el faro, blanco con la linterna roja, que destaca contra\nun cielo muy azul. Es de las paradas más fotogénicas de la costa sur y una\nde las pocas con vistas tan abiertas en todas direcciones.",
          "photos": [
            {
              "src": "/photos/islandia/dyrholaey-1.jpg",
              "caption": "La playa negra vista desde lo alto del promontorio",
              "date": "2026-05-01",
              "width": 900,
              "height": 1600
            },
            {
              "src": "/photos/islandia/dyrholaey-2.jpg",
              "caption": "El faro de Dyrhólaey contra el cielo azul",
              "date": "2026-05-01",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "vik-camping",
          "name": "Camping de Vík",
          "country": "IS",
          "coords": [
            -19.0105,
            63.419
          ],
          "dayStart": 3,
          "dayEnd": 4,
          "title": "Noche en Vík",
          "body": "Terminamos el día en el camping de Vík, el pueblo más al sur de Islandia,\nentre las montañas y la costa. Montamos la tienda sobre el coche y\ndormimos allí para empezar al día siguiente por la playa negra de\nReynisfjara, a un paso.",
          "arrivalMode": "car"
        },
        {
          "id": "reynisfjara",
          "name": "Playa de Reynisfjara",
          "country": "IS",
          "coords": [
            -19.0435,
            63.4034
          ],
          "dayStart": 4,
          "title": "Columnas de basalto frente al Atlántico",
          "body": "Reynisfjara es la playa negra más famosa del país: arena y guijarros\noscuros, un acantilado de columnas de basalto perfectamente hexagonales y,\nmar adentro, los farallones de Reynisdrangar.\n\nLas olas del Atlántico llegan con mucha fuerza y no conviene acercarse al\nagua, así que lo mejor es mirar el mar desde la pared de basalto, con la\ngente convertida en puntitos al pie de la roca.",
          "photos": [
            {
              "src": "/photos/islandia/reynisfjara-1.jpg",
              "caption": "Las columnas de basalto y los farallones al fondo",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "kirkjubaejarklaustur",
          "name": "Kirkjubæjarklaustur",
          "country": "IS",
          "coords": [
            -18.1767,
            63.779
          ],
          "dayStart": 4,
          "title": "Un cañón de paredes verdes y un río en el fondo",
          "body": "Cerca de Kirkjubæjarklaustur nos asomamos al cañón de Fjaðrárgljúfur. Las\nparedes, de roca cubierta de musgo, caen casi en vertical y el río\nserpentea abajo, encajonado entre muros que se van cerrando en curvas.\n\nSe ve desde el borde por un sendero corto, y cada recodo enseña una pared\ndistinta, todas con ese verde apagado de la primavera islandesa.",
          "photos": [
            {
              "src": "/photos/islandia/kirkjubaejarklaustur-1.jpg",
              "caption": "El río serpenteando en el fondo del cañón",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        }
      ]
    },
    {
      "id": "sureste",
      "title": "Glaciares del sureste",
      "subtitle": "De Svínafellsjökull a Höfn y Vestrahorn",
      "color": "#B7A3E8",
      "stops": [
        {
          "id": "svinafellsjokull",
          "name": "Glaciar Svínafellsjökull",
          "country": "IS",
          "coords": [
            -16.878,
            64.0006
          ],
          "dayStart": 4,
          "title": "El glaciar de Interstellar",
          "body": "Cerca de Fagurhólsmýri llegamos a Svínafellsjökull, una lengua del gran\ncasquete Vatnajökull, el glaciar que se usó para rodar las escenas del\nplaneta helado de Interstellar.\n\nEl hielo del frente sale en agujas grises y negras, rayadas de ceniza, y\ndetrás se levantan montañas cubiertas de nieve y glaciares colgantes bajo\nun cielo de nubes bajas.",
          "photos": [
            {
              "src": "/photos/islandia/fagurholsmyri-1.jpg",
              "caption": "El frente del glaciar, con la montaña nevada detrás",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "jokulsarlon",
          "name": "Jökulsárlón",
          "country": "IS",
          "coords": [
            -16.1807,
            64.0489
          ],
          "dayStart": 4,
          "title": "Icebergs a la deriva en la laguna",
          "body": "Jökulsárlón es una laguna glaciar llena de icebergs que se desprenden del\nBreiðamerkurjökull y van saliendo poco a poco hacia el mar. Los bloques\ntienen todos los tonos del hielo, del blanco rayado de ceniza al azul\nturquesa de las caras recién rotas.\n\nLa laguna se cruza por el puente de la Ruta 1, que a contraluz y con las\nnubes abiertas deja una de las imágenes más bonitas del día.",
          "photos": [
            {
              "src": "/photos/islandia/jokulsarlon-1.jpg",
              "caption": "Icebergs azules y blancos en la laguna",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/jokulsarlon-2.jpg",
              "caption": "El puente de la Ruta 1 a contraluz, con el glaciar detrás",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "hofn-camping",
          "name": "Camping de Höfn",
          "country": "IS",
          "coords": [
            -15.2029,
            64.2631
          ],
          "dayStart": 4,
          "dayEnd": 5,
          "title": "Llegada a Höfn al atardecer",
          "body": "Llegamos al camping de Höfn í Hornafirði hacia las nueve y media de la\nnoche. La luz ya era baja y bonita: cielo con vetas rosas, montañas con\nnieve en la cima y una lengua de agua plana que reflejaba todo.",
          "photos": [
            {
              "src": "/photos/islandia/hofn-camping-1.jpg",
              "caption": "El fiordo al atardecer, desde el camping",
              "date": "2026-05-02",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "stokksnes",
          "name": "Stokksnes",
          "country": "IS",
          "coords": [
            -14.9802,
            64.2502
          ],
          "dayStart": 5,
          "title": "La playa espejo con Vestrahorn",
          "body": "Por la mañana volvimos a la costa para ver la playa espejo de Höfn, en\nStokksnes, con la silueta dentada de Vestrahorn detrás. Cuando la marea y\nla luz acompañan, la arena mojada refleja la montaña entera.\n\nEse día no se veía muy bien: el cielo estaba cubierto y el agua tenía una\ncapa de hielo que rompía el reflejo, pero la montaña, con sus laderas de\ngrava gris, sigue impresionando.",
          "photos": [
            {
              "src": "/photos/islandia/stokksnes-1.jpg",
              "caption": "Vestrahorn reflejado en el agua helada",
              "date": "2026-05-03",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        }
      ]
    },
    {
      "id": "este-norte",
      "title": "Este y norte",
      "subtitle": "Cascadas, fumarolas y Akureyri",
      "color": "#9DC88D",
      "stops": [
        {
          "id": "fljotsdalsherad",
          "name": "Fljótsdalshérað",
          "country": "IS",
          "coords": [
            -15.2713,
            65.1778
          ],
          "dayStart": 5,
          "title": "Una cascada entre columnas de basalto",
          "body": "Tras Höfn pusimos rumbo al norte por el este del país, por la comarca de\nFljótsdalshérað. Ya de tarde nos paramos ante una cascada que cae entre\ncolumnas de basalto, con nieve todavía en las laderas y gotas congeladas\nen los bordes.",
          "photos": [
            {
              "src": "/photos/islandia/fljotsdalsherad-1.jpg",
              "caption": "La cascada entre las columnas de basalto",
              "date": "2026-05-03",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "gasolinera",
          "name": "Gasolinera en el páramo",
          "country": "IS",
          "coords": [
            -15.9117,
            65.4379
          ],
          "dayStart": 6,
          "title": "Una gasolinera en mitad de la nada",
          "body": "Entre el este y el lago Mývatn la carretera cruza un páramo desierto, sin\npueblos durante kilómetros. En mitad de la nada apareció una gasolinera de\ncaseta de madera con dos tejados a dos aguas, con el Jeep delante.\n\nParar a repostar en un sitio así, con las montañas peladas y la nieve a\nlos lados, es parte del viaje.",
          "photos": [
            {
              "src": "/photos/islandia/gasolinera-1.jpg",
              "caption": "El Jeep delante de la caseta de la gasolinera",
              "date": "2026-05-04",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "dettifoss",
          "name": "Dettifoss",
          "country": "IS",
          "coords": [
            -16.3846,
            65.8147
          ],
          "dayStart": 6,
          "title": "Una de las cascadas más potentes de Europa",
          "body": "Dettifoss se oye antes de verse. Es una de las cascadas más potentes de\nEuropa: el río Jökulsá á Fjöllum se despeña de golpe por un cañón y\nlevanta una nube de agua que se ve desde lejos.\n\nLa foto es un fotograma de un vídeo grabado allí, en el que la masa de\nagua blanca llena todo el encuadre.",
          "photos": [
            {
              "src": "/photos/islandia/dettifoss-1.jpg",
              "caption": "Fotograma del vídeo de Dettifoss",
              "date": "2026-05-04",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "skutustadahreppur",
          "name": "Skútustaðahreppur",
          "country": "IS",
          "coords": [
            -16.8089,
            65.6396
          ],
          "dayStart": 6,
          "title": "Fumarolas y barro hirviendo junto al Mývatn",
          "body": "En el municipio de Skútustaðahreppur, junto al lago Mývatn, el suelo está\nvivo: una llanura de color óxido con fumarolas que sueltan vapor, charcos\nde barro y zonas teñidas de amarillo y rojo por el azufre.\n\nHay pasarelas para caminar entre ellas, con la nieve a manchas sobre la\ntierra caliente y una carretera que se pierde entre las colinas.",
          "photos": [
            {
              "src": "/photos/islandia/skutustadahreppur-1.jpg",
              "caption": "Una fumarola entre la tierra roja y la nieve",
              "date": "2026-05-04",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "fosshol",
          "name": "Fosshóll",
          "country": "IS",
          "coords": [
            -17.5508,
            65.6828
          ],
          "dayStart": 6,
          "title": "Una cascada en forma de herradura",
          "body": "En Fosshóll, junto a la Ruta 1, paramos a ver la cascada, que cae en un\nsemicírculo ancho sobre un cañón de roca oscura. La bruma sube del pie del\nsalto y deja el borde cubierto de escarcha.\n\nLa imagen es un fotograma de un vídeo, con el agua cayendo por toda la\ncurva de la cascada.",
          "photos": [
            {
              "src": "/photos/islandia/fosshol-1.jpg",
              "caption": "Fotograma del vídeo de la cascada",
              "date": "2026-05-04",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "akureyri",
          "name": "Akureyri",
          "country": "IS",
          "coords": [
            -18.0894,
            65.6809
          ],
          "dayStart": 6,
          "dayEnd": 7,
          "title": "La capital del norte, con semáforos de corazón",
          "body": "Akureyri es la ciudad más grande del norte, y llegamos a ella a última\nhora de la tarde. Lo primero que se ve es la iglesia, de hormigón con dos\ntorres de líneas rectas, al final de una escalera ancha que sube desde el\ncentro.\n\nPor las calles hay murales enormes en las fachadas y, en los semáforos, la\nluz roja tiene forma de corazón: un detalle pequeño que se ha convertido\nen símbolo de la ciudad.",
          "photos": [
            {
              "src": "/photos/islandia/akureyri-1.jpg",
              "caption": "La iglesia de Akureyri, al final de la escalera",
              "date": "2026-05-04",
              "width": 900,
              "height": 1600
            },
            {
              "src": "/photos/islandia/akureyri-2.jpg",
              "caption": "Un mural en la fachada de un edificio del centro",
              "date": "2026-05-04",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/akureyri-3.jpg",
              "caption": "El semáforo con la luz roja en forma de corazón",
              "date": "2026-05-05",
              "width": 900,
              "height": 1600
            }
          ],
          "arrivalMode": "car"
        }
      ]
    },
    {
      "id": "oeste",
      "title": "Oeste y Snæfellsnes",
      "subtitle": "De Hvítserkur a Kirkjufell",
      "color": "#E8907A",
      "stops": [
        {
          "id": "hvitserkur",
          "name": "Hvítserkur, cerca de Hvammstangi",
          "country": "IS",
          "coords": [
            -20.6371,
            65.6023
          ],
          "dayStart": 7,
          "title": "El troll de piedra en el mar",
          "body": "Al salir de Akureyri empezó un día largo de conducción hacia el oeste.\nCerca de Hvammstangi paramos a ver Hvítserkur, un peñasco de basalto de\nunos quince metros que sale del agua con dos patas, como si fuera un\nanimal bebiendo.\n\nSegún la leyenda es un troll al que la luz del sol sorprendió en la\norilla. La roca está manchada de blanco por las aves que anidan allí. La\nimagen es un fotograma de un vídeo.",
          "photos": [
            {
              "src": "/photos/islandia/hvammstangi-1.jpg",
              "caption": "Fotograma del vídeo de Hvítserkur",
              "date": "2026-05-05",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "borgarnes",
          "name": "Camping de Borgarnes",
          "country": "IS",
          "coords": [
            -21.9066,
            64.5337
          ],
          "dayStart": 7,
          "dayEnd": 8,
          "title": "Noche en Borgarnes",
          "body": "Tras el día de carretera llegamos a Borgarnes, un pueblo sobre un fiordo\nen la entrada de la península de Snæfellsnes, y pasamos la noche en su\ncamping para empezar al día siguiente por la costa norte de la península.",
          "arrivalMode": "car"
        },
        {
          "id": "grundarfjordur",
          "name": "Grundarfjörður",
          "country": "IS",
          "coords": [
            -23.3123,
            64.926
          ],
          "dayStart": 8,
          "title": "Kirkjufell, la montaña más fotografiada",
          "body": "En Grundarfjörður está Kirkjufell, una montaña con forma de sombrero\npuntiagudo que sale solitaria junto al mar. Es la montaña más fotografiada\nde Islandia, y al pie tiene una cascada pequeña, Kirkjufellsfoss, que le\nhace de primer plano.\n\nCon el cielo gris del día, la montaña, de laderas pardas y verdes, domina\ntodo el valle.",
          "photos": [
            {
              "src": "/photos/islandia/grundarfjordur-1.jpg",
              "caption": "Kirkjufell, con la cascada al pie",
              "date": "2026-05-06",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "eyja-miklaholtshreppur",
          "name": "Eyja- og Miklaholtshreppur",
          "country": "IS",
          "coords": [
            -22.367,
            64.8578
          ],
          "dayStart": 8,
          "title": "El muro de basalto de Gerðuberg",
          "body": "De vuelta hacia el sur, en el municipio de Eyja- og Miklaholtshreppur,\nestá Gerðuberg: un muro de columnas de basalto de unos mil metros de largo\ny varios de alto, tan regulares que parecen hechas a mano.\n\nCon el sol bajo de la tarde, el muro se recorta oscuro contra las nubes y\nel campo de lava que hay delante.",
          "photos": [
            {
              "src": "/photos/islandia/eyja-miklaholtshreppur-1.jpg",
              "caption": "Las columnas de basalto de Gerðuberg",
              "date": "2026-05-06",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        }
      ]
    },
    {
      "id": "despedida",
      "title": "Reikiavik y despedida",
      "subtitle": "La capital, la Blue Lagoon y vuelta a casa",
      "color": "#DE9CC4",
      "stops": [
        {
          "id": "reikiavik",
          "name": "Reikiavik",
          "country": "IS",
          "coords": [
            -21.9328,
            64.1461
          ],
          "dayStart": 9,
          "dayEnd": 10,
          "title": "Dos días en la capital",
          "body": "Dedicamos dos días a Reikiavik. El primero, perrito caliente en la calle\n(en Islandia son un clásico), paseo por el centro y, en la calle que sube\na la iglesia, el asfalto pintado con los colores del arcoíris.\n\nJunto al mar está Sun Voyager (Sólfar), la escultura de acero con forma de\nbarco vikingo, con las montañas nevadas de la bahía de fondo. En una\nlibrería, un cartel resume el país con humor: *Not just cold, but also\nexpensive*.\n\nY dominando la ciudad, Hallgrímskirkja, la iglesia de hormigón de líneas\nverticales inspiradas en las columnas de basalto, con la estatua de Leif\nEriksson delante.",
          "photos": [
            {
              "src": "/photos/islandia/reikiavik-1.jpg",
              "caption": "Perritos calientes con todo, en plena calle",
              "date": "2026-05-07",
              "width": 900,
              "height": 1600
            },
            {
              "src": "/photos/islandia/reikiavik-2.jpg",
              "caption": "La calle del arcoíris, con Hallgrímskirkja al fondo",
              "date": "2026-05-07",
              "width": 900,
              "height": 1600
            },
            {
              "src": "/photos/islandia/reikiavik-3.jpg",
              "caption": "Sun Voyager con la bahía y las montañas detrás",
              "date": "2026-05-07",
              "width": 1600,
              "height": 900
            },
            {
              "src": "/photos/islandia/reikiavik-4.jpg",
              "caption": "Un cartel en una librería: no solo frío, también caro",
              "date": "2026-05-08",
              "width": 900,
              "height": 1600
            },
            {
              "src": "/photos/islandia/reikiavik-5.jpg",
              "caption": "Hallgrímskirkja y la estatua de Leif Eriksson",
              "date": "2026-05-08",
              "width": 900,
              "height": 1600
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "blue-lagoon",
          "name": "Blue Lagoon",
          "country": "IS",
          "coords": [
            -22.4485,
            63.8801
          ],
          "dayStart": 11,
          "title": "Despedida en las aguas termales",
          "body": "El último día fuimos a la Blue Lagoon, en Grindavík, un campo de lava con\nuna laguna de agua caliente de color azul lechoso. El vapor lo cubre todo\ny las nubes bajas dejan el paisaje en grises, con la gente flotando en el\nagua entre la niebla.\n\nEra la forma más tranquila de cerrar el viaje antes de volver al\naeropuerto.",
          "photos": [
            {
              "src": "/photos/islandia/blue-lagoon-1.jpg",
              "caption": "El vapor sobre la laguna, con la colina de lava detrás",
              "date": "2026-05-09",
              "width": 1600,
              "height": 900
            }
          ],
          "arrivalMode": "car"
        },
        {
          "id": "keflavik-regreso",
          "name": "Aeropuerto de Keflavík",
          "country": "IS",
          "coords": [
            -22.5442,
            63.9731
          ],
          "dayStart": 11,
          "title": "Vuelta a casa",
          "body": "Cerramos el círculo donde empezó: devolvemos el coche en Keflavík y\ncogemos el vuelo de vuelta a casa, después de once días entre cascadas,\nglaciares, playas negras y carreteras vacías.",
          "arrivalMode": "car"
        }
      ]
    }
  ]
};
