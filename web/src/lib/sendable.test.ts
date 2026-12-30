import { describe, expect, it } from 'vitest';
import { fromDocument, updateChapter, updateStop, splitChapter, validateDraft, type Draft } from '@/lib/editor';
import { appendStop, setStopDay } from '@/lib/editorDays';
import { DOC, sequence, stop } from '@/lib/editorStore.fixtures';
import { sendable } from '@/lib/sendable';

const saved = fromDocument(DOC);
const names = (draft: Draft | null) => draft?.chapters.map((chapter) => chapter.stops.map((s) => s.name));

function check(draft: Draft, base: Draft = saved, rejected?: Parameters<typeof sendable>[2]): Draft | null {
  const result = sendable(draft, base, rejected);
  if (result !== null) expect(validateDraft(result)).toEqual([]);
  return result;
}

describe('sendable', () => {
  it('un borrador válido va tal cual', () => {
    const draft = updateStop(saved, 'b', { name: 'Vik' });
    expect(check(draft)).toBe(draft);
  });

  it('un campo no válido va con su valor guardado y el resto de la parada con lo escrito', () => {
    const draft = updateStop(saved, 'b', { name: ' ', body: 'Texto', coords: [] });
    expect(check(draft)?.chapters[0]?.stops[1]).toMatchObject({ name: 'B', body: 'Texto', coords: [-20, 64] });
  });

  it('los dos días vuelven juntos', () => {
    const base = updateStop(saved, 'b', { dayStart: 2, dayEnd: 3 });
    const draft = updateStop(base, 'b', { dayStart: 5, dayEnd: 4 });
    expect(check(draft, base)?.chapters[0]?.stops[1]).toMatchObject({ dayStart: 2, dayEnd: 3 });
  });

  it('una parada nueva a medias se queda fuera, también si es la primera', () => {
    const { draft } = appendStop(saved, { name: 'Mirador', country: null, coords: [] }, 1, sequence('n'));
    expect(names(check(draft))).toEqual([['A', 'B'], ['C', 'D']]);

    const unplaced = stop('n', { slug: '', coords: [], arrivalMode: null });
    const first: Draft = { chapters: draft.chapters.slice(0, 1).map((c) => ({ ...c, stops: [unplaced, stop('a')] })) };
    expect(check(first)?.chapters[0]?.stops).toMatchObject([{ id: 'a', arrivalMode: null }]);
  });

  it('una parada guardada que deja de ser la primera por una que aún no va sigue siendo la primera', () => {
    const { draft } = appendStop({ chapters: [] }, { name: 'Mirador', country: null, coords: [] }, 1, sequence('c', 'n'));
    expect(check(draft, { chapters: [] })).toBeNull();
  });

  it('un capítulo guardado sin título lleva el suyo; uno nuevo, sus paradas van con las de al lado', () => {
    expect(check(updateChapter(saved, 'sur', { title: '' }))?.chapters[1]?.title).toBe('Sur');
    const split = updateChapter(splitChapter(saved, 'd', sequence('n')), 'n', { title: '' });
    expect(names(check(split))).toEqual([['A', 'B'], ['C', 'D']]);
  });

  it('un viaje nuevo con el nombre de su capítulo vacío usa el de siempre', () => {
    const { draft } = appendStop({ chapters: [] }, { name: 'Vik', country: 'IS', coords: [-19, 63] }, 1, sequence('c', 'n'));
    expect(check(updateChapter(draft, 'c', { title: '' }), { chapters: [] })?.chapters[0]?.title).toBeTruthy();
  });

  it('lo que rechazó el servidor cuenta como no válido', () => {
    const draft = updateStop(updateStop(saved, 'b', { name: 'Larguísimo' }), 'c', { name: 'Vik' });
    expect(names(check(draft, saved, [{ chapterId: 'norte', stopId: 'b', field: 'name' }]))).toEqual([['A', 'B'], ['Vik', 'D']]);
  });

  it('sin paradas no hay nada que enviar', () => {
    expect(check({ chapters: [] })).toBeNull();
  });

  it('un cambio de día válido no se toca', () => {
    const draft = setStopDay(saved, 'd', 4);
    expect(check(draft)).toBe(draft);
  });
});
