import { describe, expect, it } from 'vitest';
import { savedMeters, suggestionMessage } from '@/lib/suggestedOrder';

describe('savedMeters', () => {
  it('devuelve el ahorro si llega al 5 %', () => {
    expect(savedMeters({ currentDistanceM: 1_000_000, suggestedDistanceM: 950_000 })).toBe(50_000);
  });
  it('no lo da por debajo del 5 % ni si empeora', () => {
    expect(savedMeters({ currentDistanceM: 1_000_000, suggestedDistanceM: 960_000 })).toBeNull();
    expect(savedMeters({ currentDistanceM: 1000, suggestedDistanceM: 1200 })).toBeNull();
    expect(savedMeters({ currentDistanceM: 0, suggestedDistanceM: 0 })).toBeNull();
  });
});

describe('suggestionMessage', () => {
  it('dice cuánto se ahorra', () => {
    expect(suggestionMessage({ currentDistanceM: 500_000, suggestedDistanceM: 416_000 })).toBe('Ahorras 84 km en línea recta');
  });
  it('dice que el orden ya es bueno', () => {
    expect(suggestionMessage({ currentDistanceM: 500_000, suggestedDistanceM: 499_000 })).toBe('El orden actual ya es bueno');
  });
});
