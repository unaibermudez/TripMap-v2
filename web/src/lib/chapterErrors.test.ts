import { describe, expect, it } from 'vitest';
import { chapterErrors, firstError, locatedErrors, touchedKey } from '@/lib/chapterErrors';
import { addChapter, addStop, fromDocument, type Draft } from '@/lib/editor';
import type { ServerError } from '@/lib/editorStore';

const EMPTY: Draft = fromDocument({ chapters: [] });

describe('chapterErrors', () => {
  it('un borrador sin capítulos da un error del viaje', () => {
    expect(chapterErrors(EMPTY, []).trip.length).toBeGreaterThan(0);
  });

  it('un capítulo nuevo sin título ni paradas lleva sus errores en su campo', () => {
    const draft = addChapter(EMPTY, () => 'c1');
    const errors = chapterErrors(draft, []).byChapter['c1'];
    expect(errors?.title).toBeDefined();
  });

  it('un error del servidor sobre el título aparece en su campo', () => {
    const draft = addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1');
    const server: ServerError = {
      pointer: '/chapters/0/title',
      message: 'Ese título ya existe',
      chapterId: 'c1',
      stopId: null,
      field: 'title',
    };
    expect(chapterErrors(draft, [server]).byChapter['c1']?.title).toBeDefined();
  });

  it('un error de parada va a su campo y no al capítulo', () => {
    const draft = addChapter(EMPTY, () => 'c1');
    const server: ServerError = { pointer: '/chapters/0/stops/0/name', message: 'x', chapterId: 'c1', stopId: 's1', field: 'name' };
    const errors = chapterErrors(draft, [server]);
    expect(errors.byStop['s1']?.name).toBe('x');
    expect(errors.byChapter['c1']?.general).toBeUndefined();
  });

  it('una parada nueva vacía tiene errores en nombre, título, país y coordenadas', () => {
    const draft = addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1');
    const errors = chapterErrors(draft, []).byStop['s1'];
    expect(errors?.name).toBeDefined();
    expect(errors?.title).toBeDefined();
    expect(errors?.country).toBeDefined();
    expect(errors?.coords).toBeDefined();
  });

  it('un campo de parada sin formulario propio va a su general', () => {
    const draft = addChapter(EMPTY, () => 'c1');
    const server: ServerError = { pointer: '/chapters/0/stops/0/photos', message: 'x', chapterId: 'c1', stopId: 's1', field: 'photos' };
    expect(chapterErrors(draft, [server]).byStop['s1']?.general).toBe('x');
  });
});

describe('chapterErrors con visibilidad', () => {
  const hidden = { touched: {}, reveal: false };

  it('un capítulo y una parada recién añadidos no enseñan errores hasta tocarlos', () => {
    const draft = addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1');
    const errors = chapterErrors(draft, [], hidden);
    expect(errors.byChapter['c1']).toBeUndefined();
    expect(errors.byStop['s1']).toBeUndefined();
    expect(chapterErrors(EMPTY, [], hidden).trip).toEqual([]);
  });

  it('un campo tocado enseña su error y solo el suyo', () => {
    const draft = addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1');
    const errors = chapterErrors(draft, [], { touched: { [touchedKey('s1', 'name')]: true }, reveal: false });
    expect(Object.keys(errors.byStop['s1'] ?? {})).toEqual(['name']);
  });

  it('tras intentar guardar se enseña todo', () => {
    const draft = addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1');
    const errors = chapterErrors(draft, [], { touched: {}, reveal: true });
    expect(errors.byChapter['c1']?.title).toBeDefined();
    expect(errors.byStop['s1']?.coords).toBeDefined();
  });

  it('lo que ya estaba guardado enseña sus errores sin tocarlo, y los del servidor siempre', () => {
    const saved = fromDocument({ chapters: [{ id: 'c1', title: '', subtitle: null, color: '#c2410c', stops: [] }] });
    expect(chapterErrors(saved, [], hidden).byChapter['c1']?.title).toBeDefined();
    const draft = addChapter(EMPTY, () => 'c2');
    const server: ServerError = { pointer: '/chapters/0/title', message: 'x', chapterId: 'c2', stopId: null, field: 'title' };
    expect(chapterErrors(draft, [server], hidden).byChapter['c2']?.title).toBe('x');
  });
});

describe('firstError', () => {
  const draft = addStop(addStop(addChapter(addStop(addChapter(EMPTY, () => 'c1'), 'c1', () => 's1'), () => 'c2'), 'c2', () => 's2'), 'c2', () => 's3');
  const at = (chapterId: string | null, stopId: string | null) => ({ chapterId, stopId, field: null });

  it('sigue el orden del itinerario: capítulo y, dentro, el propio capítulo antes que sus paradas', () => {
    expect(firstError(draft, [at('c2', 's3'), at('c2', 's2'), at('c2', null)])).toEqual(at('c2', null));
    expect(firstError(draft, [at('c2', 's3'), at('c1', 's1')])).toEqual(at('c1', 's1'));
    expect(firstError(draft, [at('c2', 's3'), at('c2', 's2')])).toEqual(at('c2', 's2'));
  });

  it('salta los errores del viaje y los de capítulos que ya no están', () => {
    expect(firstError(draft, [at(null, null), at('otro', null), at('c2', 's3')])).toEqual(at('c2', 's3'));
    expect(firstError(draft, [at(null, null)])).toBeNull();
    expect(firstError(draft, [])).toBeNull();
  });

  it('con locatedErrors señala el primer capítulo incompleto del borrador', () => {
    expect(firstError(draft, locatedErrors(draft, []))).toMatchObject({ chapterId: 'c1', stopId: null });
  });
});
