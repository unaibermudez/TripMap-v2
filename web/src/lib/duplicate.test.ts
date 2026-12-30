import { describe, expect, it } from 'vitest';
import { chapterSchedule, isIsoDate, toRequest, validateDuplicate, copyNotes } from '@/lib/duplicate';

const CHAPTERS = [
  { title: 'Sur', stops: [{ dayStart: 1 }, { dayStart: 2, dayEnd: 2 }] },
  { title: 'Norte', stops: [{ dayStart: 3 }, { dayStart: 3, dayEnd: 4 }] },
  { title: 'Vacío', stops: [] },
];

describe('chapterSchedule', () => {
  it('pone fechas a cada capítulo según el día 1', () => {
    const schedule = chapterSchedule(CHAPTERS, '2027-06-12');
    expect(schedule.map((chapter) => chapter.title)).toEqual(['Sur', 'Norte']);
    expect(schedule.map((chapter) => chapter.days)).toEqual(['días 1 a 2', 'días 3 a 4']);
    expect(schedule[0]?.dates).toBe('12–13 jun 2027');
    expect(schedule[1]?.dates).toBe('14–15 jun 2027');
  });

  it('un capítulo de un solo día lo dice en singular', () => {
    expect(chapterSchedule([{ title: 'A', stops: [{ dayStart: 5 }] }], '2027-06-12')[0]?.days).toBe('día 5');
  });

  it('cruza el cambio de mes y de año', () => {
    expect(chapterSchedule([{ title: 'A', stops: [{ dayStart: 1, dayEnd: 4 }] }], '2026-12-30')[0]?.dates).toBe('30 dic 2026 – 2 ene 2027');
  });
});

describe('isIsoDate', () => {
  it('acepta fechas que existen y rechaza el resto', () => {
    expect(isIsoDate('2027-06-12')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('2027-13-01')).toBe(false);
    expect(isIsoDate('12/06/2027')).toBe(false);
    expect(isIsoDate('')).toBe(false);
  });
});

describe('validateDuplicate', () => {
  it('sin errores con un nombre y una fecha', () => {
    expect(validateDuplicate({ title: 'Mi viaje', startDate: '2027-06-12' })).toEqual({});
  });

  it('pide el nombre y la fecha', () => {
    expect(validateDuplicate({ title: '   ', startDate: '' })).toEqual({
      title: 'Pon un nombre al viaje.',
      startDate: 'Elige el día en que empieza.',
    });
  });

  it('limita el nombre y comprueba que la fecha exista', () => {
    const errors = validateDuplicate({ title: 'x'.repeat(201), startDate: '2027-02-30' });
    expect(errors['title']).toContain('200');
    expect(errors['startDate']).toBe('Esa fecha no existe.');
  });
});

describe('toRequest', () => {
  it('recorta el nombre', () => {
    expect(toRequest({ title: '  Mi viaje ', startDate: '2027-06-12' })).toEqual({ title: 'Mi viaje', startDate: '2027-06-12' });
  });
});

describe('copyNotes', () => {
  it('sin paradas no cuenta «las 0 paradas»', () => {
    for (const idea of [true, false]) {
      expect(copyNotes(0, idea, 'Ane').all).toBe('Este viaje todavía no tiene paradas, así que tu copia empieza vacía. Solo la ves tú.');
    }
  });

  it('de una idea se copia todo y de otro viaje, la ruta', () => {
    expect(copyNotes(2, true, undefined)).toEqual({ route: undefined, all: 'Las 2 paradas, con sus textos y fotos. Solo la ves tú.' });
    expect(copyNotes(1, false, 'Ane').route).toBe('Te llevas la ruta y la parada con su día. Las fotos y el relato son de Ane y se quedan en su viaje.');
    expect(copyNotes(3, false, undefined).route).toBe('Te llevas la ruta y las 3 paradas con sus días. Las fotos y el relato se quedan en el viaje original.');
  });
});
