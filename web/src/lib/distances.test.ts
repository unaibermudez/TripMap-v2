import { describe, expect, it } from 'vitest';
import { formatDistance, formatDuration, legLabel, legsFromGeometry } from '@/lib/distances';

describe('formatDistance', () => {
  it('lleva un decimal con coma por debajo de 10 km', () => {
    expect(formatDistance(7400)).toBe('7,4 km');
    expect(formatDistance(400)).toBe('0,4 km');
  });
  it('redondea a km enteros desde 10 km', () => {
    expect(formatDistance(132_000)).toBe('132 km');
    expect(formatDistance(10_400)).toBe('10 km');
  });
});

describe('formatDuration', () => {
  it('da horas y minutos', () => {
    expect(formatDuration(6600)).toBe('1 h 50 min');
    expect(formatDuration(7200)).toBe('2 h');
    expect(formatDuration(2700)).toBe('45 min');
  });
  it('no baja de un minuto', () => {
    expect(formatDuration(10)).toBe('1 min');
  });
});

describe('legLabel', () => {
  it('junta distancia y duración', () => {
    expect(legLabel({ distanceM: 132_000, durationS: 6600 })).toBe('132 km · 1 h 50 min por carretera');
  });
  it('sin duración, solo la distancia', () => {
    expect(legLabel({ distanceM: 132_000, durationS: null })).toBe('132 km por carretera');
  });
});

describe('legsFromGeometry', () => {
  const feature = (stopId: string, extra: Record<string, unknown>) => ({
    type: 'Feature' as const,
    properties: { stopId, source: 'OSRM' as const, ...extra },
    geometry: { type: 'LineString' as const, coordinates: [] },
  });
  it('recoge solo los tramos con distancia', () => {
    const legs = legsFromGeometry({
      type: 'FeatureCollection',
      features: [feature('a', { distanceM: 1500, durationS: 120 }), feature('b', {}), feature('c', { distanceM: null, durationS: null })],
    });
    expect(legs).toEqual({ a: { distanceM: 1500, durationS: 120 } });
  });
});
