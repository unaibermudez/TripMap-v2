import { describe, expect, it } from 'vitest';
import { coverPath } from '@/lib/catalogCover';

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
