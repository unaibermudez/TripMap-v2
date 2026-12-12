import { describe, expect, it } from 'vitest';
import { coordText, numberText, parseNumber, setCoord } from '@/lib/stopFields';

describe('stopFields', () => {
  it('un texto vacío es NaN y se pinta vacío', () => {
    expect(parseNumber('  ')).toBeNaN();
    expect(numberText(parseNumber(''))).toBe('');
    expect(numberText(parseNumber('-21.5'))).toBe('-21.5');
  });

  it('escribe la longitud antes que la latitud', () => {
    expect(setCoord([], 'lon', '-21.12')).toEqual([-21.12, Number.NaN]);
    expect(setCoord([-21.12, Number.NaN], 'lat', '64.27')).toEqual([-21.12, 64.27]);
  });

  it('la latitud sola no mueve la longitud', () => {
    const coords = setCoord([], 'lat', '64.27');
    expect(coordText(coords, 'lon')).toBe('');
    expect(coordText(coords, 'lat')).toBe('64.27');
  });

  it('vaciar las dos las deja en []', () => {
    expect(setCoord([1, Number.NaN], 'lon', '')).toEqual([]);
    expect(setCoord([1, 2], 'lat', '')).toEqual([1, Number.NaN]);
  });
});
