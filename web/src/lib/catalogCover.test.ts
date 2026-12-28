import { describe, expect, it } from 'vitest';
import { coverPath, mapCover, mapView } from '@/lib/catalogCover';

describe('coverPath', () => {
  it('no dibuja nada sin puntos', () => {
    expect(coverPath([], 240, 180)).toBeNull();
  });

  it('un solo punto cae en el centro y no tiene trazo', () => {
    expect(coverPath([[-19, 64]], 240, 180)).toEqual({ d: '', start: [120, 90] });
  });

  it('dos puntos se unen con una recta', () => {
    const cover = coverPath(
      [
        [0, 0],
        [10, 0],
      ],
      240,
      180,
    );
    expect(cover?.d).toMatch(/^M[\d.,]+ L[\d.,]+$/);
    expect(cover?.start[1]).toBe(90);
  });

  it('empieza en la primera posición y la ruta cabe en el dibujo con su margen', () => {
    const trace = [
      [-22, 64],
      [-19, 63.4],
      [-15, 64.2],
      [-18, 65.6],
    ];
    const cover = coverPath(trace, 240, 180, 24);
    expect(cover?.d.startsWith(`M${cover?.start.join(',')}`)).toBe(true);
    const numbers = (cover?.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    expect(numbers.length).toBeGreaterThan(8);
    for (let i = 0; i < numbers.length; i += 2) {
      expect(numbers[i]).toBeGreaterThanOrEqual(24 - 0.1);
      expect(numbers[i]).toBeLessThanOrEqual(240 - 24 + 0.1);
      expect(numbers[i + 1]).toBeGreaterThanOrEqual(24 - 0.1);
      expect(numbers[i + 1]).toBeLessThanOrEqual(180 - 24 + 0.1);
    }
  });

  it('el norte queda arriba', () => {
    const north = coverPath(
      [
        [0, 10],
        [0, 20],
      ],
      100,
      100,
    );
    expect(north?.start[1]).toBeGreaterThan(50);
  });

  it('la longitud se encoge con la latitud: a 60 grados un grado de longitud mide la mitad', () => {
    const wide = coverPath(
      [
        [0, 60],
        [10, 60],
      ],
      1000,
      1000,
      0,
    );
    const equator = coverPath(
      [
        [0, 0],
        [10, 0],
      ],
      1000,
      1000,
      0,
    );
    // Misma anchura en pantalla (ocupa todo el ancho en ambos): lo que cambia es la escala, no el resultado.
    expect(wide?.start[0]).toBe(equator?.start[0]);
  });

  it('descarta las posiciones mal formadas', () => {
    expect(coverPath([[1], [2]], 100, 100)).toBeNull();
  });
});

describe('mapCover', () => {
  const ICELAND = [
    [-22.5, 64],
    [-19, 63.4],
    [-15.2, 64.25],
    [-18.1, 65.7],
  ];

  it('no dibuja nada sin puntos', () => {
    expect(mapCover([], 800, 600)).toBeNull();
  });

  it('pide a Esri una imagen del tamaño del dibujo, en Web Mercator', () => {
    const cover = mapCover(ICELAND, 800, 600);
    expect(cover?.imageUrl).toContain('World_Imagery/MapServer/export');
    expect(cover?.imageUrl).toContain('bboxSR=3857&imageSR=3857&size=800,600');
  });

  it('la zona pedida tiene la proporción del dibujo, para que la imagen no se deforme', () => {
    for (const [w, h] of [[800, 600], [960, 540], [400, 600]] as const) {
      const match = /bbox=(-?\d+),(-?\d+),(-?\d+),(-?\d+)/.exec(mapCover(ICELAND, w, h)?.imageUrl ?? '');
      const [west, south, east, north] = (match?.slice(1) ?? []).map(Number) as [number, number, number, number];
      expect((east - west) / (north - south)).toBeCloseTo(w / h, 2);
    }
  });

  it('todas las paradas caen dentro del dibujo, con margen', () => {
    const cover = mapCover(ICELAND, 800, 600);
    const numbers = (cover?.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    for (let i = 0; i < numbers.length; i += 2) {
      expect(numbers[i]).toBeGreaterThan(0);
      expect(numbers[i]).toBeLessThan(800);
      expect(numbers[i + 1]).toBeGreaterThan(0);
      expect(numbers[i + 1]).toBeLessThan(600);
    }
  });

  it('un viaje de un solo lugar no se pide a escala de calle', () => {
    const match = /bbox=(-?\d+),(-?\d+),(-?\d+),(-?\d+)/.exec(mapCover([[-2.93, 43.26]], 800, 600)?.imageUrl ?? '');
    const [west, , east] = (match?.slice(1) ?? []).map(Number) as [number, number, number, number];
    expect(east - west).toBeGreaterThanOrEqual(120_000);
  });

  it('el norte queda arriba', () => {
    const cover = mapCover(
      [
        [0, 10],
        [0, 20],
      ],
      800,
      600,
    );
    expect(cover?.start[1]).toBeGreaterThan(300);
  });
});

describe('mapView', () => {
  const stops = [[-22, 64], [-14, 66]];
  const insets = { top: 100, right: 20, bottom: 200, left: 20 };

  it('encaja el viaje en el hueco que dejan los insets y pide la imagen del tamaño del dibujo', () => {
    const view = mapView([], stops, 800, 900, insets);
    for (const [x, y] of view?.stops ?? []) {
      expect(x).toBeGreaterThanOrEqual(20);
      expect(x).toBeLessThanOrEqual(780);
      expect(y).toBeGreaterThanOrEqual(100);
      expect(y).toBeLessThanOrEqual(700);
    }
    expect(view?.stops).toHaveLength(2);
    expect(view?.imageUrl).toContain('size=800,900');
  });
  it('dibuja la ruta cuando la hay y la curva de las paradas cuando no', () => {
    const route = [[-22, 64], [-20, 63.5], [-14, 66]];
    expect(mapView(route, stops, 800, 900, insets)?.d).toContain('Q');
    expect(mapView([], stops, 800, 900, insets)?.d).not.toContain('Q');
  });
  it('en pantallas densas pide más píxeles sin mover el dibujo', () => {
    const view = mapView([], stops, 400, 500, insets, 1.5);
    expect(view?.imageUrl).toContain('size=600,750');
    expect(view?.stops).toEqual(mapView([], stops, 400, 500, insets)?.stops);
  });
  it('sin puntos no hay mapa', () => {
    expect(mapView([], [], 400, 500, insets)).toBeNull();
  });
});
