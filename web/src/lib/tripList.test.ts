import { describe, expect, it } from 'vitest';
import { KIND_OPTIONS, VISIBILITY_OPTIONS, formatDate, kindLabel, rowActions, stopCountLabel, tripMeta, viewerPath, visibilityLabel, visibilityTone } from '@/lib/tripList';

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

  it('colorea la visibilidad', () => {
    expect(visibilityTone('PUBLIC')).toBe('ok');
    expect(visibilityTone('LINK')).toBe('accent');
    expect(visibilityTone('PRIVATE')).toBe('neutral');
  });

  it('compone la línea de datos con o sin fecha de inicio', () => {
    expect(tripMeta({ startDate: '2026-04-12', stopCount: 7, updatedAt: '2026-05-01T10:00:00Z' })).toBe(
      '12 abr 2026 · 7 paradas · actualizado 1 may 2026',
    );
    expect(tripMeta({ startDate: null, stopCount: 1, updatedAt: '2026-05-01T10:00:00Z' })).toBe('1 parada · actualizado 1 may 2026');
  });

  it('ofrece «Ver público» solo si el viaje es público', () => {
    const base = { id: 'a1', slug: 'islandia' };
    expect(rowActions({ ...base, visibility: 'PUBLIC' }).map((a) => a.key)).toEqual(['edit', 'view', 'public', 'delete']);
    expect(rowActions({ ...base, visibility: 'LINK' }).map((a) => a.key)).toEqual(['edit', 'view', 'delete']);
    expect(rowActions({ ...base, visibility: 'PUBLIC' })).toContainEqual({ key: 'public', to: '/t/islandia' });
    expect(rowActions({ ...base, visibility: 'PRIVATE' })[0]).toEqual({ key: 'edit', to: '/mis-viajes/a1/editar' });
  });

  it('las opciones del alta cubren todos los valores, con su etiqueta', () => {
    expect(KIND_OPTIONS.map((o) => o.value)).toEqual(['JOURNEY', 'TEMPLATE']);
    expect(VISIBILITY_OPTIONS.map((o) => o.label)).toEqual(['Privado', 'Con enlace', 'Público']);
  });
});
