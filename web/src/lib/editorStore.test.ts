import { describe, expect, it, vi } from 'vitest';
import type { DraftStop, IdGenerator, ItineraryDocument } from '@/lib/editor';
import { createEditorStore, type EditorStore } from '@/lib/editorStore';

function stop(id: string, extra: Partial<DraftStop> = {}): DraftStop {
  return {
    id,
    slug: id,
    name: id.toUpperCase(),
    title: id.toUpperCase(),
    country: 'IS',
    coords: [-20, 64],
    dayStart: 1,
    dayEnd: null,
    body: '',
    arrivalMode: 'car',
    arrivalVia: [],
    photos: [],
    ...extra,
  };
}

const DOC: ItineraryDocument = {
  chapters: [
    { id: 'norte', title: 'Norte', subtitle: null, color: '#c2410c', stops: [stop('a', { arrivalMode: null }), stop('b')] },
    { id: 'sur', title: 'Sur', subtitle: null, color: '#0f766e', stops: [stop('c'), stop('d')] },
  ],
};

function sequence(...values: string[]): IdGenerator {
  let i = 0;
  return () => values[i++] ?? `id-${i}`;
}

function makeStore(newId: IdGenerator = sequence('n1', 'n2')): EditorStore {
  return createEditorStore(DOC, '"v1"', newId);
}

function order(store: EditorStore): string[][] {
  return store.getState().draft.chapters.map((chapter) => chapter.stops.map((s) => s.id));
}

describe('createEditorStore', () => {
  it('parte del documento, limpio y sin selección', () => {
    const state = makeStore().getState();
    expect(state.draft.chapters.map((c) => c.id)).toEqual(['norte', 'sur']);
    expect(state.version).toBe('"v1"');
    expect(state.dirty).toBe(false);
    expect(state.selectedStopId).toBeNull();
    expect(state.serverErrors).toEqual([]);
  });

  it('las acciones cambian el borrador y lo marcan como sucio', () => {
    const store = makeStore();
    store.getState().moveStop('b', 'up');
    expect(order(store)).toEqual([['b', 'a'], ['c', 'd']]);
    expect(store.getState().dirty).toBe(true);
  });

  it('una acción que no cambia nada no notifica ni ensucia', () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().moveStop('a', 'up');
    store.getState().moveChapter('sur', 'down');
    expect(listener).not.toHaveBeenCalled();
    expect(store.getState().dirty).toBe(false);
  });

  it('cubre capítulos y paradas', () => {
    const store = makeStore();
    const s = store.getState();
    s.addChapter();
    s.updateChapter('n1', { title: 'Este' });
    s.moveStopToChapter('d', 'n1');
    s.moveChapter('n1', 'up');
    s.updateStop('d', { name: 'Vik' });
    expect(order(store)).toEqual([['a', 'b'], ['d'], ['c']]);
    expect(store.getState().draft.chapters[1]).toMatchObject({ id: 'n1', title: 'Este', isNew: true });
    s.removeChapter('sur');
    expect(order(store)).toEqual([['a', 'b'], ['d']]);
  });
});

describe('selección', () => {
  it('añadir una parada la selecciona', () => {
    const store = makeStore();
    store.getState().addStop('sur');
    expect(store.getState().selectedStopId).toBe('n1');
    expect(order(store)).toEqual([['a', 'b'], ['c', 'd', 'n1']]);
  });

  it('borrar la parada seleccionada, o su capítulo, la deselecciona', () => {
    const store = makeStore();
    store.getState().selectStop('c');
    store.getState().removeStop('d');
    expect(store.getState().selectedStopId).toBe('c');
    store.getState().removeStop('c');
    expect(store.getState().selectedStopId).toBeNull();

    store.getState().selectStop('a');
    store.getState().removeChapter('norte');
    expect(store.getState().selectedStopId).toBeNull();
  });
});

describe('errores del servidor', () => {
  function withErrors(): EditorStore {
    const store = makeStore();
    store.getState().setServerErrors([
      { pointer: '/chapters/1/stops/0/name', message: 'Nombre' },
      { pointer: '/chapters/1/stops/0/coords/1', message: 'Latitud' },
      { pointer: '/chapters/0/color', message: 'Color' },
    ]);
    return store;
  }

  it('se resuelven a ids y siguen en su sitio al reordenar', () => {
    const store = withErrors();
    store.getState().moveChapter('sur', 'up');
    expect(store.getState().serverErrors.map((e) => [e.chapterId, e.stopId, e.field])).toEqual([
      ['sur', 'c', 'name'],
      ['sur', 'c', 'coords'],
      ['norte', null, 'color'],
    ]);
  });

  it('editar un campo quita solo su error', () => {
    const store = withErrors();
    store.getState().updateStop('c', { name: 'Vik' });
    store.getState().updateChapter('norte', { color: '#000000' });
    expect(store.getState().serverErrors.map((e) => e.message)).toEqual(['Latitud']);
  });

  it('borrar la parada o el capítulo quita sus errores', () => {
    const store = withErrors();
    store.getState().removeStop('c');
    expect(store.getState().serverErrors.map((e) => e.message)).toEqual(['Color']);
    store.getState().removeChapter('norte');
    expect(store.getState().serverErrors).toEqual([]);
  });

  it('añadir una parada quita el error de capítulo vacío', () => {
    const store = makeStore();
    store.getState().setServerErrors([{ pointer: '/chapters/1/stops', message: 'Vacío' }]);
    store.getState().addStop('sur');
    expect(store.getState().serverErrors).toEqual([]);
  });
});

describe('markSaved', () => {
  it('toma la respuesta y la nueva versión, y conserva la selección si la parada sigue', () => {
    const store = makeStore();
    store.getState().updateStop('c', { name: 'Vik' });
    store.getState().selectStop('c');
    store.getState().setServerErrors([{ pointer: '/chapters/0/color', message: 'Color' }]);

    store.getState().markSaved({ chapters: DOC.chapters.slice(0, 1) }, '"v2"');
    expect(store.getState()).toMatchObject({ version: '"v2"', dirty: false, serverErrors: [], selectedStopId: null });

    store.getState().selectStop('a');
    store.getState().markSaved(DOC, '"v3"');
    expect(store.getState().selectedStopId).toBe('a');
  });
});

describe('setVersion', () => {
  it('cambia la versión sin tocar el borrador ni marcarlo como sucio', () => {
    const store = createEditorStore(DOC, '"v1"');
    const draft = store.getState().draft;
    store.getState().setVersion('"v2"');
    expect(store.getState().version).toBe('"v2"');
    expect(store.getState().draft).toBe(draft);
    expect(store.getState().dirty).toBe(false);
  });
});
