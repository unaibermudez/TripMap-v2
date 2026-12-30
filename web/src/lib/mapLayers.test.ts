import { describe, expect, it } from 'vitest';
import { basemapById, LABEL_FONT_STACK } from '@/lib/basemap';
import { contrastRatio } from '@/lib/color';
import {
  arrivingLayers,
  badgeFill,
  badgeImages,
  BADGE_TEXT,
  circleImage,
  drawnFilters,
  LAYER,
  tappedStop,
  minimapLayers,
  SOURCE_MINIMAP,
  SOURCE_ARRIVING,
  SOURCE_LEGS,
  SOURCE_STOPS,
  tripLayers,
  tripState,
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
  it('apila las capas de abajo arriba, con la activa arriba del todo', () => {
    expect(layersFor(0).map((layer) => layer.id)).toEqual(Object.values(LAYER));
  });

  it('solo usa capas line, circle y symbol, nunca marcadores de DOM', () => {
    for (const layer of layersFor(0)) {
      expect(['line', 'circle', 'symbol'], layer.id).toContain(layer.type);
    }
  });

  it('las líneas van en la source de legs y los puntos en la de paradas', () => {
    for (const layer of layersFor(0)) {
      const expected = layer.type === 'line' ? SOURCE_LEGS : SOURCE_STOPS;
      expect('source' in layer ? layer.source : undefined, layer.id).toBe(expected);
    }
  });

  it('el nombre usa la pila de fuentes que sirve el servidor de glyphs', () => {
    const name = layerById(layersFor(0), LAYER.name);
    if (name.type !== 'symbol') throw new Error('El nombre tiene que ser symbol.');

    expect(name.layout?.['text-font']).toEqual([...LABEL_FONT_STACK]);
  });

  it('lo recorrido hasta la parada actual va seguido y lo que falta, en puntos', () => {
    const layers = layersFor(2);
    const line = (id: string) => {
      const layer = layerById(layers, id);
      if (layer.type !== 'line') throw new Error('La ruta tiene que ser line.');
      return layer;
    };

    for (const id of [LAYER.casing, LAYER.legs]) {
      expect(matching(line(id).filter as Filter, 4), id).toEqual([0, 1]);
      expect(line(id).paint?.['line-dasharray'], id).toBeUndefined();
    }
    for (const id of [LAYER.pendingCasing, LAYER.pending]) {
      expect(matching(line(id).filter as Filter, 4), id).toEqual([2, 3]);
      expect((line(id).paint?.['line-dasharray'] as number[])[0], id).toBe(0);
    }
    expect(line(LAYER.pending).paint?.['line-color']).toEqual(line(LAYER.legs).paint?.['line-color']);
  });

  it('los puntos de la línea y los de su borde van al mismo paso, en píxeles', () => {
    const step = (id: string) => {
      const layer = layerById(layersFor(1), id);
      if (layer.type !== 'line') throw new Error('La ruta tiene que ser line.');
      const [, gap] = layer.paint?.['line-dasharray'] as number[];
      return (gap ?? 0) * (layer.paint?.['line-width'] as number);
    };

    expect(step(LAYER.pending)).toBeCloseTo(step(LAYER.pendingCasing));
  });

  it('en la primera parada todo queda por recorrer, y en la última nada', () => {
    const { filters: first } = tripState(0, false);
    const { filters: last } = tripState(3, false);

    expect(matching(first[LAYER.legs], 3)).toEqual([]);
    expect(matching(first[LAYER.pending], 3)).toEqual([0, 1, 2]);
    expect(matching(last[LAYER.legs], 3)).toEqual([0, 1, 2]);
    expect(matching(last[LAYER.pending], 3)).toEqual([]);
  });

  it('al dibujar el final solo salen los tramos hechos y los puntos alcanzados', () => {
    const start = drawnFilters(0);
    expect(matching(start[LAYER.legs] as Filter, 3)).toEqual([]);
    expect(matching(start[LAYER.dots] as Filter, 4)).toEqual([0]);

    const halfway = drawnFilters(2);
    for (const id of [LAYER.casing, LAYER.legs]) expect(matching(halfway[id] as Filter, 3)).toEqual([0, 1]);
    for (const id of [LAYER.pendingCasing, LAYER.pending]) expect(matching(halfway[id] as Filter, 3)).toEqual([]);
    expect(matching(halfway[LAYER.dots] as Filter, 4)).toEqual([0, 1, 2]);
  });

  it('en la vista general y la portada la ruta va entera seguida', () => {
    for (const numbered of [false, true]) {
      const { filters } = tripState(2, true, numbered);
      expect(matching(filters[LAYER.casing], 4)).toEqual([0, 1, 2, 3]);
      expect(matching(filters[LAYER.legs], 4)).toEqual([0, 1, 2, 3]);
      expect(matching(filters[LAYER.pendingCasing], 4)).toEqual([]);
      expect(matching(filters[LAYER.pending], 4)).toEqual([]);
    }
  });

  it('en Positron traduce el color del capítulo a uno que contrasta con el blanco', () => {
    const { palette } = basemapById('positron');
    const legs = layerById(tripLayers(palette, CHAPTER_COLORS, 1), LAYER.legs);
    if (legs.type !== 'line') throw new Error('La ruta tiene que ser line.');

    expect(legs.paint?.['line-color']).toEqual([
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
    const legs = layerById(layers, LAYER.legs);
    if (legs.type !== 'line') throw new Error('La ruta tiene que ser line.');

    expect(legs.paint?.['line-color']).toEqual([
      'match',
      ['get', 'color'],
      '#E2B35C',
      '#E2B35C',
      ['get', 'color'],
    ]);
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
      'circle-stroke-color': '#121110',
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

describe('paradas numeradas', () => {

  it('con una parada activa numera las demás y marca la actual', () => {
    const { filters } = tripState(2, false);

    expect(matching(filters[LAYER.numbers], 4)).toEqual([0, 1, 3]);
    expect(matching(filters[LAYER.current], 4)).toEqual([2]);
  });

  it('en la vista general y la portada solo deja puntos', () => {
    const { filters, dotRadius } = tripState(2, true);

    for (const id of [LAYER.name, LAYER.numbers, LAYER.current]) expect(matching(filters[id], 4), id).toEqual([]);
    expect(dotRadius).toBeGreaterThan(tripState(2, false).dotRadius);
  });

  it('en escritorio la vista general numera además todas las paradas, sin marcar ninguna', () => {
    const { filters } = tripState(2, true, true);
    expect(filters[LAYER.numbers]).toEqual(['>', ['get', 'index'], -1]);
    expect(filters[LAYER.current]).toEqual(['==', ['get', 'index'], -1]);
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

describe('de camino a la parada', () => {
  const travel = { travelling: true, drawing: true };

  it('el tramo de llegada sigue en puntos y la parada aún no lleva el marcador grande', () => {
    const { filters } = tripState(2, false, false, travel);
    expect(matching(filters[LAYER.legs] as Filter, 4)).toEqual([0]);
    expect(matching(filters[LAYER.pending] as Filter, 4)).toEqual([1, 2, 3]);
    expect(matching(filters[LAYER.current] as Filter, 5)).toEqual([]);
    expect(matching(filters[LAYER.numbers] as Filter, 5)).toEqual([0, 1, 2, 3, 4]);
  });

  it('hacia atrás no se dibuja nada: la ruta queda como al llegar', () => {
    const { filters } = tripState(2, false, false, { travelling: true, drawing: false });
    expect(matching(filters[LAYER.legs] as Filter, 4)).toEqual([0, 1]);
  });

  it('el tramo que se dibuja va en su source, aparte de las capas del viaje', () => {
    for (const layer of arrivingLayers(basemapById('satellite').palette, CHAPTER_COLORS)) {
      expect('source' in layer ? layer.source : undefined).toBe(SOURCE_ARRIVING);
      expect(layer.id.startsWith('trip-')).toBe(false);
    }
  });
});
