import { describe, expect, it } from 'vitest';
import {
  KIND_OPTIONS,
  STARTERS_BELOW,
  TRIP_FILTERS,
  VISIBILITY_OPTIONS,
  countLabel,
  filterTrips,
  formatDate,
  kindLabel,
  rowActions,
  starterEntries,
  stopCountLabel,
  thumbOf,
  tripFilterEmptyText,
  tripMeta,
  viewerPath,
  visibilityLabel,
  visibilityTone,
} from '@/lib/tripList';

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

  it('añade días y capítulos a la línea de datos, con su plural', () => {
    const base = { startDate: '2026-04-12', updatedAt: '2026-05-01T10:00:00Z' };
    expect(tripMeta({ ...base, stopCount: 30, days: 11, chapters: 6 })).toBe('12 abr 2026 · 11 días · 30 paradas · 6 capítulos · actualizado 1 may 2026');
    expect(tripMeta({ ...base, startDate: null, stopCount: 1, days: 1, chapters: 1 })).toBe('1 día · 1 parada · 1 capítulo · actualizado 1 may 2026');
    expect(tripMeta({ ...base, startDate: null, stopCount: 2, days: 0, chapters: 0 })).toBe('2 paradas · actualizado 1 may 2026');
  });

  it('dice «Todavía sin paradas» con 0 paradas y no cuenta días ni capítulos', () => {
    expect(tripMeta({ startDate: null, stopCount: 0, days: 0, chapters: 2, updatedAt: '2026-05-01T10:00:00Z' })).toBe('Todavía sin paradas · actualizado 1 may 2026');
  });

  it('cuenta viajes e itinerarios y omite el tipo que no hay', () => {
    expect(countLabel([])).toBe('');
    expect(countLabel([{ kind: 'JOURNEY' }])).toBe('1 viaje');
    expect(countLabel([{ kind: 'TEMPLATE' }, { kind: 'TEMPLATE' }])).toBe('2 itinerarios');
    expect(countLabel([{ kind: 'JOURNEY' }, { kind: 'TEMPLATE' }, { kind: 'JOURNEY' }])).toBe('2 viajes · 1 itinerario');
  });

  it('filtra por tipo sin cambiar el orden', () => {
    const trips = [
      { id: 'a', kind: 'JOURNEY' as const },
      { id: 'b', kind: 'TEMPLATE' as const },
      { id: 'c', kind: 'JOURNEY' as const },
    ];
    expect(filterTrips(trips, 'todos').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(filterTrips(trips, 'hechos').map((t) => t.id)).toEqual(['a', 'c']);
    expect(filterTrips(trips, 'itinerarios').map((t) => t.id)).toEqual(['b']);
    expect(TRIP_FILTERS.map((f) => f.label)).toEqual(['Todos', 'Viajes', 'Itinerarios']);
  });

  it('da un texto vacío por filtro, y ninguno con «Todos»', () => {
    expect(tripFilterEmptyText('hechos')).toMatch(/No tienes viajes/);
    expect(tripFilterEmptyText('itinerarios')).toMatch(/No tienes itinerarios/);
    expect(tripFilterEmptyText('todos')).toBeNull();
  });

  it('ofrece itinerarios para empezar solo con menos de 3 viajes y como mucho 3', () => {
    const templates = ['a', 'b', 'c', 'd'];
    expect(STARTERS_BELOW).toBe(3);
    expect(starterEntries(templates, 0)).toEqual(['a', 'b', 'c']);
    expect(starterEntries(templates, 2)).toEqual(['a', 'b', 'c']);
    expect(starterEntries(templates, 3)).toEqual([]);
    expect(starterEntries(['a'], 1)).toEqual(['a']);
    expect(starterEntries([], 0)).toEqual([]);
  });

  describe('thumbOf', () => {
    const trace = [[-21.9, 64.1], [-19, 63.5], [-16, 64.2]];
    const cover = { coverSrc: '/m/a.jpg', coverWidth: 1600, coverHeight: 900, coverFocus: '40% 30%' };

    it('prefiere la portada, con su punto de interés', () => {
      expect(thumbOf({ ...cover, trace })).toEqual({ kind: 'cover', cover: { src: '/m/a.jpg', width: 1600, height: 900, focus: '40% 30%' } });
      expect(thumbOf({ ...cover, coverFocus: null })).toMatchObject({ cover: { focus: null } });
    });

    it('sin portada, o con una incompleta, dibuja el trazo dentro del recuadro', () => {
      for (const trip of [{ trace }, { coverSrc: null, coverWidth: null, coverHeight: null, trace }, { coverSrc: '/m/a.jpg', trace }]) {
        const thumb = thumbOf(trip);
        expect(thumb.kind).toBe('trace');
        if (thumb.kind !== 'trace') continue;
        expect(thumb.d).toMatch(/^M[\d.,-]+ L/);
        const numbers = (thumb.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
        const xs = numbers.filter((_, i) => i % 2 === 0);
        const ys = numbers.filter((_, i) => i % 2 === 1);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(14);
        expect(Math.max(...xs)).toBeLessThanOrEqual(132 - 14);
        expect(Math.min(...ys)).toBeGreaterThanOrEqual(14);
        expect(Math.max(...ys)).toBeLessThanOrEqual(88 - 14);
      }
    });

    it('sin portada ni trazo utilizable, el marcador', () => {
      expect(thumbOf({})).toEqual({ kind: 'marker' });
      expect(thumbOf({ trace: [] })).toEqual({ kind: 'marker' });
      expect(thumbOf({ trace: [[-19, 64]] })).toEqual({ kind: 'marker' });
    });
  });
});
