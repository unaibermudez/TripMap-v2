import { describe, expect, it, vi } from 'vitest';
import type { DraftStop, IdGenerator, ItineraryDocument, ItineraryInput } from '@/lib/editor';
import type { ItineraryApi, LoadResult, PutResult } from '@/lib/itinerarySave';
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

/** Una API simulada: cada PUT espera a que el test lo resuelva, para poder editar con él en vuelo. */
function fakeApi(loaded: LoadResult = { kind: 'loaded', document: DOC, version: '"v9"' }) {
  const puts: { input: ItineraryInput; version: string; resolve: (result: PutResult) => void }[] = [];
  const api: ItineraryApi = {
    put: (input, version) => new Promise<PutResult>((resolve) => puts.push({ input, version, resolve })),
    load: () => Promise.resolve(loaded),
  };
  return { api, puts };
}

/** La respuesta del servidor a un cuerpo: los capítulos sin id reciben uno. */
function savedFrom(input: ItineraryInput): ItineraryDocument {
  return { chapters: input.chapters.map(({ id, ...chapter }, i) => ({ ...chapter, subtitle: chapter.subtitle ?? null, id: id ?? `srv-${i}` })) };
}

function nextPut(puts: ReturnType<typeof fakeApi>['puts']) {
  const put = puts.at(-1);
  if (put === undefined) throw new Error('No se ha enviado ningún PUT.');
  return put;
}

describe('save', () => {
  it('sin cambios no envía nada', async () => {
    const { api, puts } = fakeApi();
    await makeStore().getState().save(api);
    expect(puts).toHaveLength(0);
  });

  it('con errores del cliente no envía y pasa a invalid', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore();
    store.getState().updateStop('c', { name: '' });
    await store.getState().save(api);
    expect(puts).toHaveLength(0);
    expect(store.getState().saveStatus).toBe('invalid');
  });

  it('envía el borrador con If-Match y adopta la respuesta', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore();
    store.getState().addChapter();
    store.getState().updateChapter('n1', { title: 'Este' });
    store.getState().moveStopToChapter('d', 'n1');
    const saving = store.getState().save(api);
    expect(store.getState().saveStatus).toBe('saving');
    const put = nextPut(puts);
    expect(put.version).toBe('"v1"');
    expect(put.input.chapters[2]?.id).toBeUndefined();
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;
    expect(store.getState()).toMatchObject({ saveStatus: 'saved', dirty: false, version: '"v2"' });
    expect(store.getState().draft.chapters[2]).toMatchObject({ id: 'srv-2', isNew: false });
  });

  it('lo editado con el PUT en vuelo no se pierde y sigue sucio', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore(sequence('e1'));
    store.getState().addStop('sur');
    store.getState().updateStop('e1', { name: 'Vík', title: 'Vík', country: 'IS', coords: [-19, 63.4] });
    const saving = store.getState().save(api);
    store.getState().updateStop('e1', { body: 'Playa negra' });
    // Un segundo guardado con el primero en vuelo no hace nada.
    await store.getState().save(api);
    expect(puts).toHaveLength(1);

    const put = nextPut(puts);
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;
    const state = store.getState();
    expect(state).toMatchObject({ dirty: true, version: '"v2"', saveStatus: 'saved' });
    const e1 = state.draft.chapters[1]?.stops.find((s) => s.id === 'e1');
    expect(e1).toMatchObject({ body: 'Playa negra', slug: 'vik' });

    const again = store.getState().save(api);
    const second = nextPut(puts);
    expect(second.version).toBe('"v2"');
    expect(second.input.chapters[1]?.stops.find((s) => s.id === 'e1')).toMatchObject({ slug: 'vik', body: 'Playa negra' });
    second.resolve({ kind: 'saved', document: savedFrom(second.input), version: '"v3"' });
    await again;
    expect(store.getState().dirty).toBe(false);
  });

  it('un 422 pinta los errores en su parada y la selecciona', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore();
    store.getState().updateStop('d', { name: 'Hella' });
    const saving = store.getState().save(api);
    // Reordenar en vuelo no mueve el error: se resuelve contra lo enviado.
    store.getState().moveChapter('sur', 'up');
    nextPut(puts).resolve({ kind: 'invalid', errors: [{ pointer: '/chapters/1/stops/1/slug', message: 'Slug repetido.' }], message: 'No válido' });
    await saving;
    expect(store.getState()).toMatchObject({ saveStatus: 'invalid', saveMessage: 'No válido', selectedStopId: 'd', dirty: true });
    expect(store.getState().serverErrors).toMatchObject([{ chapterId: 'sur', stopId: 'd', field: 'slug' }]);
  });

  it('un error de red o del servidor deja el borrador sucio con su mensaje', async () => {
    const store = makeStore();
    store.getState().updateStop('d', { name: 'Hella' });
    const api: ItineraryApi = { put: () => Promise.reject(new TypeError('Failed to fetch')), load: () => Promise.reject(new TypeError('x')) };
    await store.getState().save(api);
    expect(store.getState()).toMatchObject({ saveStatus: 'failed', dirty: true });
    expect(store.getState().saveMessage).toContain('conectar');
  });
});

describe('conflicto (412)', () => {
  async function conflicted() {
    const fake = fakeApi({ kind: 'loaded', document: { chapters: DOC.chapters.slice(1) }, version: '"v9"' });
    const store = makeStore();
    store.getState().updateStop('d', { name: 'Hella' });
    store.getState().selectStop('a');
    const saving = store.getState().save(fake.api);
    nextPut(fake.puts).resolve({ kind: 'conflict' });
    await saving;
    expect(store.getState().saveStatus).toBe('conflict');
    return { store, ...fake };
  }

  it('recargar descarta el borrador y parte de la versión guardada', async () => {
    const { store, api } = await conflicted();
    await store.getState().reloadSaved(api);
    expect(store.getState()).toMatchObject({ saveStatus: 'idle', dirty: false, version: '"v9"', selectedStopId: null });
    expect(order(store)).toEqual([['c', 'd']]);
  });

  it('sobrescribir repite el PUT con el borrador y el ETag actual', async () => {
    const { store, api, puts } = await conflicted();
    const overwriting = store.getState().overwrite(api);
    await vi.waitFor(() => expect(puts).toHaveLength(2));
    const put = nextPut(puts);
    expect(put.version).toBe('"v9"');
    expect(put.input.chapters.flatMap((c) => c.stops.map((s) => s.name))).toEqual(['A', 'B', 'C', 'Hella']);
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v10"' });
    await overwriting;
    expect(store.getState()).toMatchObject({ saveStatus: 'saved', dirty: false, version: '"v10"' });
  });

  it('si no se puede leer la versión actual, sigue en conflicto con el mensaje', async () => {
    const store = makeStore();
    store.getState().updateStop('d', { name: 'Hella' });
    const { api } = fakeApi({ kind: 'failed', message: 'No se ha podido leer' });
    await store.getState().reloadSaved(api);
    expect(store.getState()).toMatchObject({ saveStatus: 'conflict', saveMessage: 'No se ha podido leer', dirty: true });
  });
});

describe('selectFirstError', () => {
  it('selecciona la primera parada con error y devuelve dónde está', () => {
    const store = makeStore();
    store.getState().updateStop('d', { title: '' });
    store.getState().updateStop('b', { country: 'islandia' });
    expect(store.getState().selectFirstError()).toMatchObject({ chapterId: 'norte', stopId: 'b' });
    expect(store.getState().selectedStopId).toBe('b');
  });

  it('un error de capítulo no cambia la selección', () => {
    const store = makeStore();
    store.getState().selectStop('c');
    store.getState().updateChapter('sur', { title: '' });
    expect(store.getState().selectFirstError()).toMatchObject({ chapterId: 'sur', stopId: null });
    expect(store.getState().selectedStopId).toBe('c');
  });
});
