import { describe, expect, it } from 'vitest';
import { countryCodeOf, nextActiveIndex, searchableQuery, searchErrorMessage } from '@/lib/placeSearch';

describe('searchableQuery', () => {
  it('recorta y exige dos caracteres', () => {
    expect(searchableQuery(' a ')).toBeNull();
    expect(searchableQuery('  Va ')).toBe('Va');
  });
});

describe('searchErrorMessage', () => {
  it('distingue límite, caída y otros fallos', () => {
    expect(searchErrorMessage(429)).toBe('Demasiadas búsquedas; espera un momento');
    expect(searchErrorMessage(503)).toBe('El buscador no responde; coloca la parada con un clic en el mapa');
    expect(searchErrorMessage(null)).toContain('clic en el mapa');
    expect(searchErrorMessage(400)).toContain('prueba de nuevo');
  });
});

describe('nextActiveIndex', () => {
  it('recorre la lista dando la vuelta', () => {
    expect(nextActiveIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(nextActiveIndex(2, 'ArrowDown', 3)).toBe(0);
    expect(nextActiveIndex(-1, 'ArrowUp', 3)).toBe(2);
    expect(nextActiveIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(nextActiveIndex(1, 'Home', 3)).toBe(0);
    expect(nextActiveIndex(0, 'End', 3)).toBe(2);
    expect(nextActiveIndex(0, 'ArrowDown', 0)).toBe(-1);
  });
});

describe('countryCodeOf', () => {
  it('solo acepta dos letras', () => {
    expect(countryCodeOf('is')).toBe('IS');
    expect(countryCodeOf('ISL')).toBeNull();
    expect(countryCodeOf(null)).toBeNull();
    expect(countryCodeOf(undefined)).toBeNull();
  });
});
