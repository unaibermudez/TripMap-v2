import { describe, expect, it } from 'vitest';
import { deleteTripText, emptyTrashText, neighborId, purgeLabel, retentionSummary, trashedMeta, trashLinkLabel } from '@/lib/trash';

// Sin `Z`: hora local, que es en la que se cuentan los días.
const now = new Date('2026-12-31T23:00:00');
const at = (local: string) => new Date(local).toISOString();

describe('purgeLabel', () => {
  it('cuenta días de calendario, no periodos de 24 horas', () => {
    expect(purgeLabel(at('2027-01-01T01:00:00'), now)).toEqual({ text: 'Se borra mañana', urgent: true });
    expect(purgeLabel(at('2027-01-02T00:30:00'), now)).toEqual({ text: 'Se borra en 2 días', urgent: false });
    expect(purgeLabel(at('2027-01-28T12:00:00'), now)).toEqual({ text: 'Se borra en 28 días', urgent: false });
  });

  it('el mismo día, o ya vencido, es «hoy»', () => {
    expect(purgeLabel(at('2026-12-31T23:30:00'), now)).toEqual({ text: 'Se borra hoy', urgent: true });
    expect(purgeLabel(at('2026-12-29T10:00:00'), now)).toEqual({ text: 'Se borra hoy', urgent: true });
  });
});

describe('textos de la papelera', () => {
  it('singular y plural', () => {
    expect(trashLinkLabel(1)).toBe('Papelera · 1 viaje');
    expect(trashLinkLabel(3)).toBe('Papelera · 3 viajes');
    expect(retentionSummary(1)).toContain('se guardan 1 día.');
    expect(emptyTrashText(30)).toContain('aquí 30 días');
    expect(deleteTripText('Lisboa', 7)).toContain('«Lisboa» irá a la papelera y podrás recuperarlo durante 7 días.');
  });

  it('los datos de un viaje borrado, con y sin paradas', () => {
    expect(trashedMeta({ startDate: '2027-04-02', days: 14, stopCount: 18 })).toBe('2 abr 2027 · 14 días · 18 paradas');
    expect(trashedMeta({ startDate: null, days: 1, stopCount: 1 })).toBe('1 día · 1 parada');
    expect(trashedMeta({ startDate: null, days: 0, stopCount: 0 })).toBe('Todavía sin paradas');
  });
});

describe('neighborId', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('la siguiente, la anterior si era la última y nada si no queda ninguna', () => {
    expect(neighborId(items, 'a')).toBe('b');
    expect(neighborId(items, 'c')).toBe('b');
    expect(neighborId([{ id: 'a' }], 'a')).toBeNull();
    expect(neighborId(items, 'x')).toBeNull();
  });
});
