import { describe, expect, it } from 'vitest';
import { formatCoords, formatIndex, formatPhotoCounter } from '@/lib/format';

describe('formatCoords', () => {
  it('da la latitud primero, con coma decimal y puntos cardinales en español', () => {
    expect(formatCoords([-21.1234, 64.2711])).toBe('64,27° N · 21,12° O');
  });

  it('usa S y E en el otro hemisferio', () => {
    expect(formatCoords([151.2093, -33.8688])).toBe('33,87° S · 151,21° E');
  });

  it('el cero cuenta como norte y este', () => {
    expect(formatCoords([0, 0])).toBe('0,00° N · 0,00° E');
  });
});

describe('formatIndex', () => {
  it('pasa a base 1 y rellena con ceros hasta dos cifras', () => {
    expect(formatIndex(3, 9)).toBe('04 / 09');
    expect(formatIndex(0, 1)).toBe('01 / 01');
  });

  it('rellena hasta las cifras del total cuando pasa de dos', () => {
    expect(formatIndex(4, 120)).toBe('005 / 120');
  });
});

describe('formatPhotoCounter', () => {
  it('pasa a base 1 sin rellenar', () => {
    expect(formatPhotoCounter(0, 2)).toBe('1 / 2');
    expect(formatPhotoCounter(9, 12)).toBe('10 / 12');
  });
});
