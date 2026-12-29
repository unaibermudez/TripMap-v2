import { describe, expect, it } from 'vitest';
import type { PublicTrip } from '@/lib/publicTrips';
import { clusterRadius, decodeSize, fitTitle, markerLayout, parseIconId, squareCrop, tripPoints, worldCamera, wrapTitle, frameCamera } from '@/lib/worldMap';

describe('tripPoints', () => {
  it('deja fuera los viajes sin punto', () => {
    const trips = [{ slug: 'a', point: [1, 2] }, { slug: 'b', point: null }] as PublicTrip[];
    expect(tripPoints(trips).features.map(({ properties }) => properties.slug)).toEqual(['a']);
  });
});

describe('clusterRadius', () => {
  it('en globo agrupa más, y en móvil más todavía', () => {
    expect(clusterRadius(false, true)).toBeGreaterThan(clusterRadius(false, false));
    expect(clusterRadius(true, true)).toBeGreaterThan(clusterRadius(false, true));
  });
});

describe('worldCamera', () => {
  it('en escritorio cabe el mundo entero a lo ancho', () => {
    expect(worldCamera(2048, 900, false, false)).toEqual({ center: [20, 14], zoom: 2 });
    expect(worldCamera(400, 900, false, false).zoom).toBe(1);
  });

  it('en móvil el zoom no depende del tamaño', () => {
    expect(worldCamera(390, 844, true, false).zoom).toBe(0.7);
    expect(worldCamera(390, 844, true, true).zoom).toBe(1.45);
  });
});

describe('parseIconId', () => {
  it('distingue las fotos, las elegidas y el rótulo', () => {
    expect(parseIconId('p:a')).toEqual({ label: false, selected: false, slugs: ['a'] });
    expect(parseIconId('s:a,b,')).toEqual({ label: false, selected: true, slugs: ['a', 'b'] });
    expect(parseIconId('t:a')).toEqual({ label: true, selected: false, slugs: ['a'] });
  });

  it('ignora las imágenes que no son suyas', () => {
    expect(parseIconId('trip-badge')).toBeNull();
    expect(parseIconId('p:')).toBeNull();
  });
});

describe('markerLayout', () => {
  it('un viaje es un círculo y un grupo, hasta tres solapados', () => {
    expect(markerLayout(1)).toEqual({ width: 66, diameter: 58, centers: [33] });
    expect(markerLayout(7).centers).toEqual([28, 54, 80]);
  });
});

describe('wrapTitle', () => {
  const measure = (text: string) => Array.from(text).length * 10;

  it('parte por palabras en dos líneas', () => {
    expect(wrapTitle('Islandia', 170, measure)).toEqual(['Islandia']);
    expect(wrapTitle('Oeste de Estados Unidos en 15 días', 170, measure)).toEqual(['Oeste de Estados', 'Unidos en 15 días']);
  });

  it('reparte las dos líneas para no dejar una palabra suelta', () => {
    expect(wrapTitle('Marruecos en 10 días', 170, measure)).toEqual(['Marruecos', 'en 10 días']);
  });

  it('lo que no cabe en dos líneas acaba en puntos suspensivos', () => {
    expect(wrapTitle('Oeste de Estados Unidos en 15 días con desvíos', 170, measure)).toEqual(['Oeste de Estados', 'Unidos en 15 día…']);
    expect(wrapTitle('Supercalifragilístico', 100, measure)).toEqual(['Supercali…']);
  });
});

describe('fitTitle', () => {
  const measure = (text: string) => text.length * 10;

  it('recorta solo lo que no cabe', () => {
    expect(fitTitle('Islandia', 100, measure)).toBe('Islandia');
    expect(fitTitle('Costa Vasca en 3 días', 110, measure)).toBe('Costa Vasc…');
    expect(fitTitle('Costa Vasca', 70, measure)).toBe('Costa…');
  });
});

describe('squareCrop', () => {
  it('centra sin punto de interés y lo sigue si lo hay', () => {
    expect(squareCrop(200, 100, null)).toEqual({ x: 50, y: 0, side: 100 });
    expect(squareCrop(100, 300, '50% 25%')).toEqual({ x: 0, y: 50, side: 100 });
    expect(squareCrop(200, 100, 'raro')).toEqual({ x: 50, y: 0, side: 100 });
  });
});

describe('decodeSize', () => {
  it('ajusta el lado corto', () => {
    expect(decodeSize(1600, 900, 116)).toEqual({ resizeHeight: 116 });
    expect(decodeSize(900, 1600, 116)).toEqual({ resizeWidth: 116 });
  });
});

describe('frameCamera', () => {
  const world = (zoom: number) => 512 * 2 ** zoom;

  it('con un punto lo centra sin acercarse demasiado', () => {
    const { center, zoom } = frameCamera([[-19, 64]], 1440, 360);
    expect(center[0]).toBeCloseTo(-19);
    expect(center[1]).toBeCloseTo(64);
    expect(zoom).toBeLessThanOrEqual(3);
  });

  it('a ambos lados del antimeridiano se centra en él, no en la otra cara del mundo', () => {
    const { center } = frameCamera([[175, -40], [-175, -14]], 1440, 360);
    expect(Math.abs(center[0])).toBeCloseTo(180);
  });

  it('no repite el mundo si los puntos caben así, y si no, se aleja', () => {
    expect(world(frameCamera([[-70, 10], [100, 20]], 1440, 360).zoom)).toBeGreaterThanOrEqual(1440);
    expect(world(frameCamera([[0, 70], [10, -55]], 1440, 360).zoom)).toBeLessThan(1440);
  });
});
