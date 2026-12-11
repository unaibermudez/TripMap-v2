import { describe, expect, it } from 'vitest';
import { arrivalLabel, travelModeHeading, travelModeLabel } from '@/lib/travel';

describe('travelModeLabel', () => {
  it('etiqueta todos los modos', () => {
    expect(travelModeLabel('bus')).toBe('en autobús');
    expect(travelModeLabel('train')).toBe('en tren');
    expect(travelModeLabel('car')).toBe('en coche');
    expect(travelModeLabel('boat')).toBe('en barco');
    expect(travelModeLabel('plane')).toBe('en avión');
    expect(travelModeLabel('foot')).toBe('a pie');
  });
});

describe('arrivalLabel', () => {
  it('antepone «Llegada» al modo', () => {
    expect(arrivalLabel('car')).toBe('Llegada en coche');
    expect(arrivalLabel('foot')).toBe('Llegada a pie');
  });
});

describe('travelModeHeading', () => {
  it('es el modo con mayúscula inicial', () => {
    expect(travelModeHeading('car')).toBe('En coche');
    expect(travelModeHeading('plane')).toBe('En avión');
    expect(travelModeHeading('foot')).toBe('A pie');
  });
});

