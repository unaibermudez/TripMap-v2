import { describe, expect, it } from 'vitest';
import type { PublicTrip } from '@/lib/publicTrips';
import { clusterRadius, decodeSize, fitTitle, markerLayout, parseIconId, squareCrop, tripPoints, worldCamera } from '@/lib/worldMap';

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
  it('lee los viajes y si está elegido', () => {
    expect(parseIconId('p:a')).toEqual({ selected: false, slugs: ['a'] });
    expect(parseIconId('s:a,b,')).toEqual({ selected: true, slugs: ['a', 'b'] });
  });

  it('ignora las imágenes que no son suyas', () => {
    expect(parseIconId('trip-badge')).toBeNull();
    expect(parseIconId('p:')).toBeNull();
  });
});

describe('markerLayout', () => {
  it('un viaje es un círculo centrado', () => {
    expect(markerLayout(1, 20)).toEqual({ width: 74, diameter: 58, centers: [37] });
  });

  it('un grupo enseña como mucho tres y se ensancha con su rótulo', () => {
    expect(markerLayout(7, 40).centers).toEqual([32, 58, 84]);
    expect(markerLayout(2, 200).width).toBe(216);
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
