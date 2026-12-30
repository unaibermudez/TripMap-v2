import { describe, expect, it } from 'vitest';
import { DEFAULT_CHAPTER_TITLE } from '@/lib/defaultChapter';
import {
  appendStop,
  dayDate,
  dayOptions,
  lastDay,
  restoreStop,
  routeSummary,
  setStopDay,
  stopRows,
  takeStop,
} from '@/lib/editorDays';
import { fromDocument, updateStop, validateDraft, type Draft, type DraftStop, type IdGenerator } from '@/lib/editor';

function stop(id: string, dayStart: number, extra: Partial<DraftStop> = {}): DraftStop {
  return {
    id,
    slug: id,
    name: id.toUpperCase(),
    title: id.toUpperCase(),
    country: 'FR',
    coords: [-2, 48],
    dayStart,
    dayEnd: null,
    body: `Relato de ${id}`,
    arrivalMode: 'car',
    arrivalVia: [],
    photos: [],
    ...extra,
  };
}

/** norte: a (día 1) y b (días 2 a 3, en barco por un punto); sur: c (día 4); este: d y e (día 5). */
function trip(): Draft {
  const chapter = (id: string, stops: DraftStop[]) => ({ id, title: id, subtitle: `Sub ${id}`, color: '#c2410c', stops });
  return fromDocument({
    chapters: [
      chapter('norte', [stop('a', 1, { arrivalMode: null }), stop('b', 2, { dayEnd: 3, arrivalMode: 'boat', arrivalVia: [[-1, 48]] })]),
      chapter('sur', [stop('c', 4)]),
      chapter('este', [stop('d', 5), stop('e', 5)]),
    ],
  });
}

const outline = (draft: Draft) => draft.chapters.map((c) => [c.id, ...c.stops.map((s) => `${s.id}${s.dayStart}`)].join(' '));

function sequence(...values: string[]): IdGenerator {
  let i = 0;
  return () => values[i++] ?? `id-${i}`;
}

describe('appendStop', () => {
  const place = { name: 'Dinan', country: 'FR', coords: [-2.04, 48.45] };

  it('la primera crea su capítulo por defecto y queda lista para guardar', () => {
    const { draft, stopId } = appendStop({ chapters: [] }, place, 1, sequence('c', 's'));
    expect(stopId).toBe('s');
    expect(draft.chapters).toMatchObject([
      { title: DEFAULT_CHAPTER_TITLE, stops: [{ id: 's', name: 'Dinan', title: 'Dinan', country: 'FR', dayStart: 1, arrivalMode: null }] },
    ]);
    expect(validateDraft(draft)).toEqual([]);
  });

  it('las siguientes van al final, en el día pedido, con el modo de la anterior', () => {
    const { draft } = appendStop(updateStop(trip(), 'e', { arrivalMode: 'bus' }), place, 6, sequence('s'));
    expect(outline(draft).at(-1)).toBe('este d5 e5 s6');
    expect(draft.chapters[2]?.stops[2]?.arrivalMode).toBe('bus');
    expect(validateDraft(draft)).toEqual([]);
  });

  it('sin país conocido hereda el de la anterior', () => {
    const { draft } = appendStop(trip(), { ...place, country: null }, 5, sequence('s'));
    expect(draft.chapters[2]?.stops[2]?.country).toBe('FR');
  });
});

describe('días', () => {
  it('el último es donde acaba la última parada, y el selector ofrece uno más', () => {
    expect(lastDay({ chapters: [] })).toBe(1);
    expect(lastDay(updateStop(trip(), 'e', { dayEnd: 7 }))).toBe(7);
    expect(dayOptions(trip())).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('agrupa por día y vuelve a encabezarlo al empezar un capítulo', () => {
    const rows = stopRows(setStopDay(trip(), 'c', 5));
    expect(rows.map((r) => [r.stop.id, r.number, r.startsDay])).toEqual([
      ['a', 1, true],
      ['b', 2, true],
      ['c', 3, true],
      ['d', 4, true],
      ['e', 5, false],
    ]);
  });

  it('la fecha sale solo con una fecha de inicio válida', () => {
    expect(dayDate('2026-05-01', 1)).toBe('Vie 1 may');
    expect(dayDate('', 1)).toBeUndefined();
    expect(dayDate('2026-02-31', 1)).toBeUndefined();
  });
});

describe('setStopDay', () => {
  it('si el orden sigue cuadrando, no la mueve, y conserva cuántos días dura', () => {
    const draft = setStopDay(trip(), 'b', 4);
    expect(outline(draft)[0]).toBe('norte a1 b4');
    expect(draft.chapters[0]?.stops[1]?.dayEnd).toBe(5);
  });

  it('hacia adelante pasa al final de ese día', () => {
    expect(outline(setStopDay(trip(), 'b', 5))).toEqual(['norte a1', 'sur c4', 'este d5 e5 b5']);
    expect(outline(setStopDay(trip(), 'd', 6))).toEqual(['norte a1 b2', 'sur c4', 'este e5 d6']);
  });

  it('hacia atrás también, y un capítulo que se queda sin paradas desaparece', () => {
    expect(outline(setStopDay(trip(), 'c', 1))).toEqual(['norte a1 c1 b2', 'este d5 e5']);
  });

  it('entre dos capítulos se queda en el suyo', () => {
    expect(outline(setStopDay(trip(), 'e', 4))).toEqual(['norte a1 b2', 'sur c4', 'este e4 d5']);
  });

  it('mover la primera deja a la nueva sin llegada y a ella con una', () => {
    const draft = setStopDay(trip(), 'a', 3);
    expect(outline(draft)[0]).toBe('norte b2 a3');
    expect(draft.chapters[0]?.stops.map((s) => s.arrivalMode)).toEqual([null, 'boat']);
    expect(validateDraft(draft)).toEqual([]);
  });

  it('el mismo día o una parada que no existe no cambian nada', () => {
    const draft = trip();
    expect(setStopDay(draft, 'b', 2)).toBe(draft);
    expect(setStopDay(draft, 'x', 2)).toBe(draft);
  });
});

describe('quitar y deshacer', () => {
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    it(`deshacer deja el viaje como estaba (${id})`, () => {
      const taken = takeStop(trip(), id);
      if (taken === null) throw new Error('No está la parada.');
      expect(taken.draft.chapters.flatMap((c) => c.stops).some((s) => s.id === id)).toBe(false);
      expect(validateDraft(taken.draft)).toEqual([]);
      expect(restoreStop(taken.draft, taken.removed)).toEqual(trip());
    });
  }

  it('conserva lo editado entretanto', () => {
    const taken = takeStop(trip(), 'a');
    if (taken === null) throw new Error('No está la parada.');
    const restored = restoreStop(updateStop(taken.draft, 'b', { body: 'Otro' }), taken.removed);
    expect(restored.chapters[0]?.stops[1]).toMatchObject({ body: 'Otro', arrivalMode: 'boat', arrivalVia: [[-1, 48]] });
  });

  it('si el viaje se quedó vacío y se empezó otro, no deja dos capítulos por defecto', () => {
    const place = { name: 'Dinan', country: 'FR', coords: [-2, 48] };
    const taken = takeStop(appendStop({ chapters: [] }, place, 1, sequence('c1', 's1')).draft, 's1');
    if (taken === null) throw new Error('No está la parada.');
    expect(taken.draft.chapters).toEqual([]);
    const restored = restoreStop(appendStop(taken.draft, place, 1, sequence('c2', 's2')).draft, taken.removed);
    expect(outline(restored)).toEqual(['c2 s11 s21']);
    expect(validateDraft(restored)).toEqual([]);
  });

  const three = (...days: number[]) =>
    fromDocument({ chapters: [{ id: 'uno', title: 'Uno', subtitle: null, color: '#c2410c', stops: days.map((day, i) => stop('abc'[i] ?? '', day, i === 0 ? { arrivalMode: null } : {})) }] });
  const take = (draft: Draft, id: string) => {
    const taken = takeStop(draft, id);
    if (taken === null) throw new Error('No está la parada.');
    return taken;
  };
  const place = { name: 'Otra', country: 'FR', coords: [-2, 48] };

  it('vuelve donde su día no desordena el viaje, sin cambiárselo', () => {
    const { draft, removed } = take(three(1, 2, 3), 'c');
    expect(outline(restoreStop(appendStop(draft, place, 2, sequence('n')).draft, removed))).toEqual(['uno a1 b2 n2 c3']);
    expect(outline(restoreStop(appendStop(draft, place, 4, sequence('n')).draft, removed))).toEqual(['uno a1 b2 c3 n4']);
  });

  it('si su capítulo ya no abarca ese día, va al que sí', () => {
    const { draft, removed } = take(trip(), 'd');
    const later = updateStop(updateStop(draft, 'e', { dayStart: 9 }), 'c', { dayStart: 4 });
    expect(outline(restoreStop(later, removed))).toEqual(['norte a1 b2', 'sur c4', 'este d5 e9']);
    const first = take(trip(), 'b');
    const shifted = updateStop(updateStop(first.draft, 'a', { dayStart: 1 }), 'c', { dayStart: 1 });
    expect(outline(restoreStop(shifted, first.removed))).toEqual(['norte a1', 'sur c1 b2', 'este d5 e5']);
  });

  it('un capítulo que vuelve también respeta los días, aunque tenga que partir otro', () => {
    const { draft, removed } = take(trip(), 'c');
    const added = updateStop(updateStop(draft, 'd', { dayStart: 3 }), 'b', { dayStart: 2, dayEnd: null });
    expect(outline(restoreStop(added, removed))).toEqual(['norte a1 b2', 'este d3', 'sur c4 e5']);
  });

  it('si otra parada ha cogido su slug, vuelve sin él', () => {
    const { draft, removed } = take(three(1, 2, 3), 'c');
    const again = updateStop(appendStop(draft, place, 3, sequence('n')).draft, 'n', { slug: 'c' });
    expect(restoreStop(again, removed).chapters[0]?.stops.map((s) => [s.id, s.slug])).toContainEqual(['c', '']);
    expect(restoreStop(draft, removed).chapters[0]?.stops.at(-1)?.slug).toBe('c');
  });

  it('una parada que no existe no se puede quitar', () => {
    expect(takeStop(trip(), 'x')).toBeNull();
  });
});

describe('routeSummary', () => {
  it('cuenta las paradas y los kilómetros en coche que se saben', () => {
    const leg = (km: number) => ({ distanceM: km * 1000, durationS: null });
    expect(routeSummary(trip(), {})).toBe('5 paradas');
    expect(routeSummary(trip(), { b: leg(9), c: leg(100), d: leg(50), e: leg(20) })).toBe('5 paradas, 170 km en coche');
    expect(routeSummary(trip(), { c: leg(100) })).toBe('5 paradas, al menos 100 km en coche');
  });
});
