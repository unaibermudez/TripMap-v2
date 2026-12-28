import { describe, expect, it } from 'vitest';
import { basemapById, LABEL_FONT_STACK } from '@/lib/basemap';
import { contrastRatio } from '@/lib/color';
import {
  badgeFill,
  badgeImages,
  BADGE_TEXT,
  circleImage,
  filtersFor,
  MOBILE_LAYER,
  mobileState,
  mobileTripLayers,
  tappedStop,
  LAYER,
  minimapLayers,
  SOURCE_MINIMAP,
  SOURCE_LEGS,
  SOURCE_STOPS,
  STOP_LAYER_IDS,
  tripLayers,
  type Filter,
  type LayerSpec,
} from '@/lib/mapLayers';

const CHAPTER_COLORS = ['#E2B35C', '#7FB8A4'];

function layersFor(index: number): LayerSpec[] {
  return tripLayers(basemapById('satellite').palette, CHAPTER_COLORS, index);
}

function layerById(layers: readonly LayerSpec[], id: string): LayerSpec {
  const layer = layers.find((candidate) => candidate.id === id);
  if (layer === undefined) throw new Error(`No hay capa "${id}".`);
  return layer;
}

/**
 * Evalúa los filtros `[op, ['get', 'index'], n]` que genera `filtersFor`, sin
 * levantar MapLibre.
 */
function passes(filter: Filter, index: number): boolean {
  if (!Array.isArray(filter)) throw new Error('Filtro inesperado.');
  const [operator, , value] = filter;
  if (typeof value !== 'number') throw new Error('Filtro inesperado.');
  switch (operator) {
    case '<':
      return index < value;
    case '>':
      return index > value;
    case '>=':
      return index >= value;
    case '==':
      return index === value;
    case '!=':
      return index !== value;
    default:
      throw new Error(`Operador inesperado: ${String(operator)}`);
  }
}

function matching(filter: Filter, count: number): number[] {
  return Array.from({ length: count }, (_, index) => index).filter((index) =>
    passes(filter, index),
  );
}

describe('tripLayers', () => {
  it('apila las capas de abajo arriba en el orden del diseño', () => {
    expect(layersFor(0).map((layer) => layer.id)).toEqual([
      LAYER.casing,
      LAYER.travelledLegs,
      LAYER.pendingLegs,
      LAYER.halo,
      LAYER.nextRing,
      LAYER.visitedStops,
      LAYER.pendingStops,
      LAYER.currentStop,
      LAYER.label,
    ]);
  });

  it('solo usa capas line, circle y symbol, nunca marcadores de DOM', () => {
    for (const layer of layersFor(0)) {
      expect(['line', 'circle', 'symbol'], layer.id).toContain(layer.type);
    }
  });

  it('cada capa cuelga de una de las dos sources del viaje', () => {
    for (const layer of layersFor(0)) {
      expect('source' in layer ? layer.source : undefined, layer.id).toSatisfy(
        (source: unknown) => source === SOURCE_LEGS || source === SOURCE_STOPS,
      );
    }
  });

  it('las líneas van en la source de legs y los puntos en la de paradas', () => {
    for (const layer of layersFor(0)) {
      if (!('source' in layer)) continue;
      const expected = layer.type === 'line' ? SOURCE_LEGS : SOURCE_STOPS;
      expect(layer.source, layer.id).toBe(expected);
    }
  });

  it('la etiqueta usa la pila de fuentes que sirve el servidor de glyphs', () => {
    const label = layerById(layersFor(0), LAYER.label);
    if (label.type !== 'symbol') throw new Error('La etiqueta tiene que ser symbol.');

    expect(label.layout?.['text-font']).toEqual([...LABEL_FONT_STACK]);
  });

  it('la etiqueta no parte en dos líneas los nombres largos', () => {
    const label = layerById(layersFor(0), LAYER.label);
    if (label.type !== 'symbol') throw new Error('La etiqueta tiene que ser symbol.');

    expect(label.layout?.['text-max-width']).toBeGreaterThanOrEqual(50);
  });

  it('sale con los filtros de la parada actual', () => {
    const layers = layersFor(2);

    for (const [id, filter] of Object.entries(filtersFor(2))) {
      const layer = layerById(layers, id);
      expect('filter' in layer ? layer.filter : undefined, id).toEqual(filter);
    }
  });

  it('las capas de paradas que atienden al ratón existen', () => {
    const ids = layersFor(0).map((layer) => layer.id);
    for (const id of STOP_LAYER_IDS) expect(ids).toContain(id);
  });

  it('en Positron traduce el color del capítulo a uno que contrasta con el blanco', () => {
    const layers = tripLayers(basemapById('positron').palette, CHAPTER_COLORS, 1);
    const travelled = layerById(layers, LAYER.travelledLegs);
    if (travelled.type !== 'line') throw new Error('Lo recorrido tiene que ser line.');
    const { palette } = basemapById('positron');

    expect(travelled.paint?.['line-color']).toEqual([
      'match',
      ['get', 'color'],
      '#E2B35C',
      palette.chapterColor('#E2B35C'),
      '#7FB8A4',
      palette.chapterColor('#7FB8A4'),
      ['get', 'color'],
    ]);
  });

  it('no repite etiquetas en el match aunque dos capítulos compartan color', () => {
    const layers = tripLayers(basemapById('satellite').palette, ['#E2B35C', '#E2B35C'], 0);
    const current = layerById(layers, LAYER.currentStop);
    if (current.type !== 'circle') throw new Error('La parada actual tiene que ser circle.');

    expect(current.paint?.['circle-color']).toEqual([
      'match',
      ['get', 'color'],
      '#E2B35C',
      '#E2B35C',
      ['get', 'color'],
    ]);
  });
});

describe('filtersFor', () => {
  // Cinco paradas, cuatro legs: el leg k va de la parada k a la k + 1.
  const STOPS = 5;
  const LEGS = 4;

  it('en la primera parada no hay nada recorrido ni visitado', () => {
    const filters = filtersFor(0);

    expect(matching(filters[LAYER.travelledLegs], LEGS)).toEqual([]);
    expect(matching(filters[LAYER.pendingLegs], LEGS)).toEqual([0, 1, 2, 3]);
    expect(matching(filters[LAYER.visitedStops], STOPS)).toEqual([]);
    expect(matching(filters[LAYER.currentStop], STOPS)).toEqual([0]);
    expect(matching(filters[LAYER.pendingStops], STOPS)).toEqual([1, 2, 3, 4]);
  });

  it('en la última parada todo está recorrido y nada pendiente', () => {
    const filters = filtersFor(STOPS - 1);

    expect(matching(filters[LAYER.travelledLegs], LEGS)).toEqual([0, 1, 2, 3]);
    expect(matching(filters[LAYER.pendingLegs], LEGS)).toEqual([]);
    expect(matching(filters[LAYER.visitedStops], STOPS)).toEqual([0, 1, 2, 3]);
    expect(matching(filters[LAYER.currentStop], STOPS)).toEqual([4]);
    expect(matching(filters[LAYER.pendingStops], STOPS)).toEqual([]);
  });

  it('en medio reparte cada leg y cada parada en una sola capa', () => {
    const filters = filtersFor(2);

    expect(matching(filters[LAYER.travelledLegs], LEGS)).toEqual([0, 1]);
    expect(matching(filters[LAYER.pendingLegs], LEGS)).toEqual([2, 3]);
    expect(matching(filters[LAYER.visitedStops], STOPS)).toEqual([0, 1]);
    expect(matching(filters[LAYER.currentStop], STOPS)).toEqual([2]);
    expect(matching(filters[LAYER.pendingStops], STOPS)).toEqual([3, 4]);
  });

  it('el anillo marca la parada siguiente, y en la última no hay', () => {
    expect(matching(filtersFor(1)[LAYER.nextRing], STOPS)).toEqual([2]);
    expect(matching(filtersFor(STOPS - 1)[LAYER.nextRing], STOPS)).toEqual([]);
    expect(matching(filtersFor(0, true)[LAYER.nextRing], STOPS)).toEqual([]);
  });

  it('el halo y la etiqueta siguen a la parada actual', () => {
    const filters = filtersFor(3);

    expect(matching(filters[LAYER.halo], STOPS)).toEqual([3]);
    expect(matching(filters[LAYER.label], STOPS)).toEqual([3]);
  });
});

describe('minimapLayers', () => {
  it('pinta halo y punto en el color del capítulo, sobre la source del minimapa', () => {
    const layers = minimapLayers(basemapById('satellite').palette, '#E2B35C');
    expect(layers.map((layer) => layer.id)).toEqual(['minimap-halo', 'minimap-stop']);
    for (const layer of layers) {
      expect(layer.type).toBe('circle');
      expect('source' in layer && layer.source).toBe(SOURCE_MINIMAP);
    }
    expect(layers[0]?.paint).toMatchObject({ 'circle-radius': 13, 'circle-stroke-color': '#E2B35C' });
    expect(layers[1]?.paint).toMatchObject({
      'circle-radius': 6,
      'circle-color': '#E2B35C',
      'circle-stroke-color': '#0C1215',
    });
  });

  it('en Positron oscurece el color del capítulo, como en el mapa grande', () => {
    const positron = basemapById('positron').palette;
    const [halo, stop] = minimapLayers(positron, '#E2B35C');
    const dark = positron.chapterColor('#E2B35C');
    expect(dark).not.toBe('#E2B35C');
    expect(halo?.paint).toMatchObject({ 'circle-stroke-color': dark });
    expect(stop?.paint).toMatchObject({ 'circle-color': dark, 'circle-stroke-color': '#FFFFFF' });
  });
});

describe('filtersFor en la portada (preview)', () => {
  it('pinta el viaje entero como recorrido y solo marca la parada de salida', () => {
    const filters = filtersFor(0, true);
    expect(matching(filters[LAYER.travelledLegs], 4)).toEqual([0, 1, 2, 3]);
    expect(matching(filters[LAYER.pendingLegs], 4)).toEqual([]);
    expect(matching(filters[LAYER.visitedStops], 5)).toEqual([1, 2, 3, 4]);
    expect(matching(filters[LAYER.pendingStops], 5)).toEqual([]);
    expect(matching(filters[LAYER.currentStop], 5)).toEqual([0]);
    expect(matching(filters[LAYER.label], 5)).toEqual([0]);
  });
});

describe('capas de móvil', () => {
  const layers = mobileTripLayers(basemapById('satellite').palette, CHAPTER_COLORS, 2);

  it('pinta la ruta entera en el color del capítulo, sin filtro ni punteado', () => {
    const legs = layerById(layers, MOBILE_LAYER.legs);
    if (legs.type !== 'line') throw new Error('La ruta tiene que ser line.');

    expect(legs.filter).toBeUndefined();
    expect(legs.paint?.['line-dasharray']).toBeUndefined();
  });

  it('no comparte ids con escritorio y deja la activa arriba del todo', () => {
    const desktop: string[] = Object.values(LAYER);

    for (const layer of layers) expect(desktop).not.toContain(layer.id);
    expect(layers.at(-1)?.id).toBe(MOBILE_LAYER.current);
  });

  it('con una parada activa numera las demás y marca la actual', () => {
    const { filters } = mobileState(2, false);

    expect(matching(filters[MOBILE_LAYER.numbers], 4)).toEqual([0, 1, 3]);
    expect(matching(filters[MOBILE_LAYER.current], 4)).toEqual([2]);
  });

  it('en la vista general y la portada solo deja puntos', () => {
    const { filters, dotRadius } = mobileState(2, true);

    for (const filter of Object.values(filters)) expect(matching(filter, 4)).toEqual([]);
    expect(dotRadius).toBeGreaterThan(mobileState(2, false).dotRadius);
  });

  it('el número blanco pasa AA sobre cualquier color de capítulo', () => {
    const steps = ['00', '33', '66', '80', '99', 'CC', 'FF'];
    for (const r of steps) {
      for (const g of steps) {
        for (const b of steps) {
          const fill = badgeFill(`#${r}${g}${b}`);
          expect(contrastRatio(fill, BADGE_TEXT), fill).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('dibuja un círculo con borde blanco y esquinas transparentes', () => {
    const { width, data } = circleImage('#102030', { diameter: 24, border: 2 });
    const pixel = (x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];

    expect(pixel(0, 0)[3]).toBe(0);
    expect(pixel(width / 2, width / 2)).toEqual([16, 32, 48, 255]);
    expect(pixel(width / 2, 2)).toEqual([255, 255, 255, 255]);
  });

  it('registra una imagen por color más la de la activa', () => {
    expect(badgeImages(['#E2B35C', '#E2B35C', '#7FB8A4'])).toHaveLength(3);
  });
});

describe('tappedStop', () => {
  const stops = [
    { x: 0, y: 0 },
    { x: 30, y: 0 },
    { x: 0, y: 0 },
  ];

  it('elige la más cercana dentro de los 44 px', () => {
    expect(tappedStop({ x: 20, y: 0 }, stops, 0)).toBe(1);
    expect(tappedStop({ x: 30, y: 22 }, stops, 0)).toBe(1);
  });

  it('no elige nada fuera de la zona táctil', () => {
    expect(tappedStop({ x: 30, y: 23 }, stops, 0)).toBeNull();
  });

  it('con dos pasadas a pocos píxeles gana la numerada aunque quede algo más lejos', () => {
    const passes = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 5, y: 0 }];

    expect(tappedStop({ x: 0, y: 0 }, passes, 2)).toBe(2);
    expect(tappedStop({ x: 5, y: 0 }, passes, 1)).toBe(0);
  });

  it('con dos en el mismo sitio gana la más próxima a la actual', () => {
    expect(tappedStop({ x: 1, y: 1 }, stops, 2)).toBe(2);
    expect(tappedStop({ x: 1, y: 1 }, stops, 0)).toBe(0);
  });
});
