import { describe, expect, it } from 'vitest';
import {
  formatDistance,
  formatDuration,
  legLabel,
  legsFromGeometry,
  lineMeters,
  roadMeters,
} from '@/lib/distances';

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

describe('lineMeters', () => {
  it('suma los segmentos de la línea', () => {
    // Un grado de latitud son unos 111,2 km.
    expect(lineMeters([[0, 0], [0, 1], [0, 2]])).toBeCloseTo(222_390, -2);
    expect(lineMeters([[0, 0]])).toBe(0);
  });
});

describe('roadMeters', () => {
  const feature = (stopId: string, source: 'OSRM' | 'SPLINE' | 'ARC', distanceM?: number) => ({
    type: 'Feature' as const,
    properties: { stopId, source, ...(distanceM === undefined ? {} : { distanceM }) },
    geometry: { type: 'LineString' as const, coordinates: [[0, 0], [0, 1]] },
  });

  it('respeta la distancia de la API y mide la geometría de carretera si no viene', () => {
    const meters = roadMeters(
      { type: 'FeatureCollection', features: [feature('a', 'OSRM', 500), feature('b', 'OSRM')] },
      new Set(),
    );

    expect(meters.a).toBe(500);
    expect(meters.b).toBeCloseTo(111_195, -2);
  });

  it('no inventa kilómetros en rectas, curvas ni arcos', () => {
    const features = [feature('spline', 'SPLINE'), feature('arc', 'ARC'), feature('train', 'OSRM')];

    expect(roadMeters({ type: 'FeatureCollection', features }, new Set(['train']))).toEqual({});
  });
});
