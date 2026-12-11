import { describe, expect, it } from 'vitest';
import { formatDate, kindLabel, stopCountLabel, viewerPath, visibilityLabel } from '@/lib/tripList';

describe('tripList', () => {
  it('etiqueta tipo y visibilidad', () => {
    expect(kindLabel('JOURNEY')).toBe('Viaje');
    expect(visibilityLabel('LINK')).toBe('Con enlace');
  });

  it('enlaza al visor solo si es público', () => {
    expect(viewerPath({ slug: 'a', visibility: 'PUBLIC' })).toBe('/t/a');
    expect(viewerPath({ slug: 'a', visibility: 'PRIVATE' })).toBeNull();
  });

  it('formatea fechas sin desplazarlas por zona horaria', () => {
    expect(formatDate('2026-04-12')).toMatch(/^12 abr/);
    expect(formatDate('no es fecha')).toBe('no es fecha');
  });

  it('concuerda el número de paradas', () => {
    expect(stopCountLabel(1)).toBe('1 parada');
    expect(stopCountLabel(0)).toBe('0 paradas');
  });
});
