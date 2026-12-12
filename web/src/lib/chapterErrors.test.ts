import { describe, expect, it } from 'vitest';
import { chapterErrors } from '@/lib/chapterErrors';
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
