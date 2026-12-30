import { describe, expect, it, vi } from 'vitest';
import { updateStop, type DraftStop, type IdGenerator, type ItineraryDocument, type ItineraryInput } from '@/lib/editor';
import type { ItineraryApi, LoadResult, PutResult } from '@/lib/itinerarySave';
import type { TripDetails, TripPatch } from '@/lib/tripPatch';
import type { TripApi, TripPatchResult } from '@/lib/tripSave';
import { createEditorStore, currentLegs, hasUnsaved, nextStopDay, type EditorStore } from '@/lib/editorStore';
import { isTripDirty } from '@/lib/saveAll';
import type { AcceptResult, BatchResult, ProposalsApi } from '@/lib/stopProposals';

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
    s.splitChapter('d');
    s.updateChapter('n1', { title: 'Este' });
    s.moveChapter('n1', 'up');
    s.updateStop('d', { name: 'Vik' });
    expect(order(store)).toEqual([['a', 'b'], ['d'], ['c']]);
    expect(store.getState().draft.chapters[1]).toMatchObject({ id: 'n1', title: 'Este', isNew: true });
    s.joinChapter('sur');
    expect(order(store)).toEqual([['a', 'b'], ['d', 'c']]);
  });
});

describe('selección', () => {
  it('añadir una parada para colocarla en el mapa la selecciona', () => {
    const store = makeStore();
    store.getState().addStopOnMap('');
    expect(store.getState().selectedStopId).toBe('n1');
    expect(order(store)).toEqual([['a', 'b'], ['c', 'd', 'n1']]);
  });

  it('borrar la parada seleccionada la deselecciona', () => {
    const store = makeStore();
    store.getState().selectStop('c');
    store.getState().removeStop('d');
    expect(store.getState().selectedStopId).toBe('c');
    store.getState().removeStop('c');
    expect(store.getState().selectedStopId).toBeNull();
    // Un capítulo sin paradas desaparece.
    expect(order(store)).toEqual([['a', 'b']]);
  });
});

describe('paradas desde un lugar y deshacer', () => {
  const VIK = { name: 'Vik', country: 'IS', coords: [-19, 63] };

  it('elegir un lugar crea la parada sin abrirla, y la siguiente sigue en el mismo día', () => {
    const store = createEditorStore({ chapters: [] }, '"v1"', sequence('c1', 's1', 's2', 's3'));
    store.getState().addPlace(VIK);
    expect(store.getState()).toMatchObject({ selectedStopId: null, dirty: true });
    expect(nextStopDay(store.getState())).toBe(1);
    store.getState().setPendingDay(2);
    expect(nextStopDay(store.getState())).toBe(2);
    store.getState().addPlace({ ...VIK, name: 'Selfoss' });
    expect(store.getState().pendingDay).toBeNull();
    store.getState().addPlace({ ...VIK, name: 'Hella' });
    expect(store.getState().draft.chapters.flatMap((c) => c.stops).map((s) => [s.name, s.dayStart])).toEqual([
      ['Vik', 1],
      ['Selfoss', 2],
      ['Hella', 2],
    ]);
  });

  it('quitar la única parada de un viaje sin guardar lo deja sin cambios', () => {
    const store = createEditorStore({ chapters: [] }, '"v1"', sequence('c1', 's1'));
    store.getState().addPlace(VIK);
    store.getState().removeStop('s1');
    expect(store.getState()).toMatchObject({ draft: { chapters: [] }, dirty: false });
    store.getState().undoRemove();
    expect(order(store)).toEqual([['s1']]);
    expect(store.getState()).toMatchObject({ dirty: true, removed: null });
  });

  it('tras guardar se puede deshacer; el capítulo borrado en el servidor vuelve como nuevo', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore();
    store.getState().removeStop('c');
    store.getState().removeStop('d');
    const saving = store.getState().save(api);
    const put = nextPut(puts);
    expect(put.input.chapters.map((c) => c.id)).toEqual(['norte']);
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;
    store.getState().undoRemove();
    expect(order(store)).toEqual([['a', 'b'], ['d']]);
    expect(store.getState().draft.chapters[1]).toMatchObject({ title: 'Sur', isNew: true });
  });

  it('si al cambiar de capítulo o de día desaparece el suyo, deshacer lo devuelve entero aunque se siga cambiando', () => {
    const doc: ItineraryDocument = {
      chapters: ['x', 'y', 'z'].map((id, i) => ({
        id: `c${id}`, title: `Capítulo ${id}`, subtitle: `Sub ${id}`, color: '#123456',
        stops: [stop(id, { dayStart: i + 1, arrivalMode: i === 0 ? null : 'bus' })],
      })),
    };
    // El primer día ya saca a la parada de su capítulo; los demás lo recorren con ella fuera.
    for (const [id, days] of [['x', [3, 2, 4]], ['y', [4, 1, 2, 3]], ['z', [1, 2, 3, 4]]] as const) {
      const change: ((store: ReturnType<typeof createEditorStore>) => void)[] = [
        (store) => ['cx', 'cz', 'cy'].filter((c) => c !== `c${id}`).forEach((c) => store.getState().moveStopToChapter(id, c)),
        (store) => days.forEach((day) => store.getState().setStopDay(id, day)),
      ];
      for (const apply of change) {
        const store = createEditorStore(doc, '"v1"');
        const before = store.getState().draft;
        apply(store);
        store.getState().updateStop(id, { body: 'Escrito después' });
        expect(store.getState().draft.chapters).toHaveLength(2);
        store.getState().undoRemove();
        expect(store.getState().draft).toEqual(updateStop(before, id, { body: 'Escrito después' }));

        // Y si además se quita, también.
        const other = createEditorStore(doc, '"v1"');
        apply(other);
        other.getState().removeStop(id);
        other.getState().undoRemove();
        expect(other.getState().draft).toEqual(before);
      }
    }
  });

  it('cambiar de sitio sin que desaparezca ningún capítulo no ofrece deshacer', () => {
    const store = makeStore();
    store.getState().moveStopToChapter('b', 'sur');
    expect(store.getState().removed).toBeNull();
  });

  it('quitar una parada de un capítulo nuevo y guardar: deshacer la devuelve al capítulo ya guardado', async () => {
    const { api, puts } = fakeApi();
    const store = makeStore();
    store.getState().splitChapter('b');
    store.getState().moveStopToChapter('c', store.getState().draft.chapters[1]?.id ?? '');
    const created = store.getState().draft.chapters[1];
    store.getState().updateChapter(created?.id ?? '', { title: 'Nuevo' });
    store.getState().removeStop('b');
    const saving = store.getState().save(api);
    const put = nextPut(puts);
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;
    const count = store.getState().draft.chapters.length;
    store.getState().undoRemove();
    expect(store.getState().draft.chapters).toHaveLength(count);
    expect(store.getState().draft.chapters[1]?.stops.map((s) => s.id)).toEqual(['b', 'c']);
  });

  it('recargar la versión guardada olvida la parada quitada', () => {
    const store = makeStore();
    store.getState().removeStop('c');
    store.getState().markSaved(DOC, '"v2"');
    expect(store.getState().removed).toBeNull();
  });
});

describe('currentLegs', () => {
  it('una distancia vale mientras no cambie la llegada de su parada', () => {
    const leg = { distanceM: 1000, durationS: 60 };
    const store = createEditorStore(DOC, '"v1"', undefined, { b: leg, d: leg });
    store.getState().updateStop('b', { body: 'Playa' });
    expect(Object.keys(currentLegs(store.getState()))).toEqual(['b', 'd']);
    store.getState().updateStop('a', { coords: [1, 2] });
    expect(Object.keys(currentLegs(store.getState()))).toEqual(['d']);
    store.getState().updateStop('d', { arrivalMode: 'bus' });
    expect(currentLegs(store.getState())).toEqual({});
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

  it('borrar la parada o quitar el capítulo quita sus errores', () => {
    const store = withErrors();
    store.getState().removeStop('c');
    expect(store.getState().serverErrors.map((e) => e.message)).toEqual(['Color']);
    store.getState().joinChapter('norte');
    expect(store.getState().serverErrors).toEqual([]);
  });

  it('añadir una parada quita el error de viaje vacío', () => {
    const store = makeStore();
    store.getState().setServerErrors([{ pointer: '/chapters', message: 'Vacío' }]);
    store.getState().addPlace({ name: 'Vik', country: 'IS', coords: [-19, 63] });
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

describe('saveTripDetails', () => {
  const trip = { id: 't', title: 'Nuevo' } as TripDetails;

  function tripApi(overrides: Partial<TripApi> = {}) {
    const patches: { patch: TripPatch; version: string; resolve: (r: TripPatchResult) => void }[] = [];
    const api: TripApi = {
      patch: (patch, version) => new Promise<TripPatchResult>((resolve) => patches.push({ patch, version, resolve })),
      load: () => Promise.resolve({ kind: 'loaded', trip: { ...trip, title: 'Del servidor' }, version: '"v7"' }),
      ...overrides,
    };
    return { api, patches };
  }

  it('envía con la versión del store y, al guardar, la adopta sin tocar el borrador', async () => {
    const store = createEditorStore(DOC, '"v1"');
    const draft = store.getState().draft;
    const { api, patches } = tripApi();
    const saving = store.getState().saveTripDetails(api, { title: 'Nuevo' });
    expect(store.getState().tripStatus).toBe('saving');
    expect(patches[0]?.version).toBe('"v1"');
    patches[0]?.resolve({ kind: 'saved', trip, version: '"v2"' });
    expect(await saving).toEqual({ kind: 'saved', trip });
    expect(store.getState()).toMatchObject({ version: '"v2"', tripStatus: 'saved', dirty: false, draft });
  });

  it('no corre a la vez que un guardado del itinerario, ni al revés', async () => {
    const store = makeStore();
    store.getState().updateStop('a', { name: 'X' });
    const itinerary = fakeApi();
    const saving = store.getState().save(itinerary.api);
    const { api, patches } = tripApi();
    expect(await store.getState().saveTripDetails(api, { title: 'N' })).toBeNull();
    expect(patches).toHaveLength(0);
    const put = await vi.waitFor(() => nextPut(itinerary.puts));
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;

    const trips = tripApi();
    const tripSaving = store.getState().saveTripDetails(trips.api, { title: 'N' });
    store.getState().updateStop('b', { name: 'Y' });
    await store.getState().save(itinerary.api);
    expect(itinerary.puts).toHaveLength(1);
    trips.patches[0]?.resolve({ kind: 'saved', trip, version: '"v3"' });
    await tripSaving;
  });

  it('ante un 412 relee el viaje, conserva el itinerario y reintenta con la versión leída', async () => {
    const store = makeStore();
    store.getState().updateStop('a', { name: 'Editada' });
    const { api, patches } = tripApi();
    const saving = store.getState().saveTripDetails(api, { title: 'Nuevo' });
    patches[0]?.resolve({ kind: 'conflict' });
    const outcome = await saving;
    expect(outcome).toMatchObject({ kind: 'conflict', trip: { title: 'Del servidor' } });
    expect(store.getState()).toMatchObject({ tripStatus: 'conflict', version: '"v1"', dirty: true });
    expect(store.getState().draft.chapters[0]?.stops[0]?.name).toBe('Editada');

    const retry = store.getState().saveTripDetails(api, { title: 'Nuevo' });
    expect(patches[1]?.version).toBe('"v7"');
    patches[1]?.resolve({ kind: 'saved', trip, version: '"v8"' });
    await retry;
    // La versión del itinerario no avanza con un PATCH de reintento; el siguiente PATCH parte de la nueva.
    expect(store.getState()).toMatchObject({ version: '"v1"', tripRetryVersion: '"v8"', tripStatus: 'saved' });
  });

  it('guarda los errores por campo, los mensajes y los fallos de red', async () => {
    const store = makeStore();
    const { api, patches } = tripApi();
    const invalid = store.getState().saveTripDetails(api, { title: '' });
    patches[0]?.resolve({ kind: 'invalid', fields: { title: 'Obligatorio' }, message: null });
    expect(await invalid).toBeNull();
    expect(store.getState()).toMatchObject({ tripStatus: 'invalid', tripFields: { title: 'Obligatorio' } });

    const down: TripApi = { patch: () => Promise.reject(new TypeError('x')), load: () => Promise.reject(new TypeError('x')) };
    await store.getState().saveTripDetails(down, { title: 'N' });
    expect(store.getState()).toMatchObject({ tripStatus: 'failed', tripFields: {} });
    expect(store.getState().tripMessage).toBeTruthy();
  });
});

describe('modo «Mover en el mapa»', () => {
  it('una parada con coordenadas no se mueve con un clic suelto', () => {
    const store = makeStore();
    store.getState().selectStop('a');
    store.getState().placeSelected([1, 2]);
    expect(store.getState().draft.chapters[0]?.stops[0]?.coords).toEqual([-20, 64]);
    expect(store.getState().dirty).toBe(false);
  });

  it('con el modo activo, un clic la mueve y el modo termina', () => {
    const store = makeStore();
    store.getState().selectStop('a');
    store.getState().startPlacing();
    store.getState().placeSelected([1, 2]);
    expect(store.getState().draft.chapters[0]?.stops[0]?.coords).toEqual([1, 2]);
    expect(store.getState().placing).toBe(false);
    store.getState().placeSelected([3, 4]);
    expect(store.getState().draft.chapters[0]?.stops[0]?.coords).toEqual([1, 2]);
  });

  it('una parada sin coordenadas se coloca con un clic', () => {
    const store = makeStore();
    store.getState().updateStop('a', { coords: [] });
    store.getState().selectStop('a');
    store.getState().placeSelected([5, 6]);
    expect(store.getState().draft.chapters[0]?.stops[0]?.coords).toEqual([5, 6]);
  });

  it('Escape (cancelPlacing) y cambiar de parada salen del modo; sin selección no empieza', () => {
    const store = makeStore();
    store.getState().startPlacing();
    expect(store.getState().placing).toBe(false);
    store.getState().selectStop('a');
    store.getState().startPlacing();
    store.getState().cancelPlacing();
    expect(store.getState().placing).toBe(false);
    store.getState().startPlacing();
    store.getState().selectStop('b');
    expect(store.getState().placing).toBe(false);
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
    store.getState().splitChapter('d');
    store.getState().updateChapter('n1', { title: 'Este' });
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
    store.getState().addStopOnMap('');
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

  it('sobrescribir crea de nuevo los capítulos que el servidor ya no tiene', async () => {
    // El servidor de `conflicted` solo conserva el capítulo «sur».
    const { store, api, puts } = await conflicted();
    const overwriting = store.getState().overwrite(api);
    await vi.waitFor(() => expect(puts).toHaveLength(2));
    const put = nextPut(puts);
    expect(put.input.chapters.map((c) => c.id)).toEqual([undefined, 'sur']);
    expect(store.getState().draft.chapters.map((c) => c.isNew)).toEqual([true, false]);
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v10"' });
    await overwriting;
    expect(store.getState().saveStatus).toBe('saved');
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

describe('errores visibles', () => {
  it('editar o salir de un campo lo marca como tocado, una sola vez', () => {
    const store = makeStore();
    store.getState().updateStop('a', { name: '' });
    expect(store.getState().touched).toEqual({ 'a/name': true });
    const before = store.getState().touched;
    store.getState().touch('a', 'name');
    expect(store.getState().touched).toBe(before);
    store.getState().touch('norte', 'title');
    expect(store.getState().touched).toEqual({ 'a/name': true, 'norte/title': true });
  });

  it('un guardado con errores del cliente los enseña todos', async () => {
    const store = makeStore();
    store.getState().addStopOnMap('');
    expect(store.getState().revealErrors).toBe(false);
    const api: ItineraryApi = { load: vi.fn<() => Promise<LoadResult>>(), put: vi.fn<() => Promise<PutResult>>() };
    await store.getState().save(api);
    expect(store.getState().saveStatus).toBe('invalid');
    expect(store.getState().revealErrors).toBe(true);
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe('propuestas de parada', () => {
  const PROPOSAL = {
    id: 'p1',
    position: 0,
    lat: 64,
    lng: -20,
    photoIds: ['f1'],
    status: 'PENDING' as const,
  };
  const BATCH = { id: 'b1', createdAt: '2027-01-01T00:00:00Z', status: 'READY' as const, photosNoise: 0, photosWithoutGps: 0, proposals: [PROPOSAL] };
  const NEW_DOC: ItineraryDocument = {
    chapters: [{ id: 'norte', title: 'Norte', subtitle: null, color: '#c2410c', stops: [stop('a', { arrivalMode: null }), stop('b'), stop('nueva')] }],
  };

  function proposalsApi(overrides: Partial<ProposalsApi> = {}): ProposalsApi {
    return {
      load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: BATCH }),
      request: vi.fn().mockResolvedValue({ kind: 'requested', batch: { ...BATCH, status: 'PENDING', proposals: [] } }),
      accept: vi.fn().mockResolvedValue({ kind: 'accepted', document: NEW_DOC, version: '"v2"', stopId: 'nueva' }),
      discard: vi.fn().mockResolvedValue({ kind: 'discarded' }),
      ...overrides,
    };
  }

  it('abrir lee el lote y lo deja listo', async () => {
    const store = makeStore();
    await store.getState().openProposals(proposalsApi());
    expect(store.getState().proposals).toMatchObject({ open: true, status: 'ready' });
  });

  it('un 404 al leer es «sin lote» y pedir el análisis lo deja pendiente', async () => {
    const store = makeStore();
    const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'none' }) });
    await store.getState().openProposals(api);
    expect(store.getState().proposals.status).toBe('none');
    await store.getState().requestProposals(api);
    expect(store.getState().proposals.status).toBe('pending');
  });

  it('aceptar envía el ETag del itinerario y adopta el documento y la versión nuevos sin recargar', async () => {
    const store = makeStore();
    const api = proposalsApi();
    await store.getState().openProposals(api);
    await store.getState().acceptProposal(api, 'p1');
    expect(api.accept).toHaveBeenCalledWith('p1', '"v1"', undefined);
    const state = store.getState();
    expect(state.version).toBe('"v2"');
    expect(state.dirty).toBe(false);
    expect(state.selectedStopId).toBe('nueva');
    expect(state.draft.chapters[0]?.stops.map((s) => s.id)).toContain('nueva');
    expect(state.proposals.batch?.proposals[0]?.status).toBe('ACCEPTED');
  });

  it('mover el punto de una propuesta lo guarda y viaja como lat/lng junto a la corrección de la tarjeta', async () => {
    const store = makeStore();
    const api = proposalsApi();
    await store.getState().openProposals(api);
    store.getState().moveProposal('p1', [-21.5, 64.25]);
    expect(store.getState().proposals).toMatchObject({ focusedId: 'p1', moved: { p1: [-21.5, 64.25] } });
    await store.getState().acceptProposal(api, 'p1', { name: 'Otro' });
    expect(api.accept).toHaveBeenCalledWith('p1', '"v1"', { name: 'Otro', lng: -21.5, lat: 64.25 });
  });

  it('«Aceptar las N» también envía el punto movido de cada propuesta', async () => {
    const store = makeStore();
    const two = { ...BATCH, proposals: [PROPOSAL, { ...PROPOSAL, id: 'p2' }] };
    const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: two }) });
    await store.getState().openProposals(api);
    store.getState().moveProposal('p2', [1, 2]);
    await store.getState().acceptAllProposals(api);
    expect(api.accept).toHaveBeenNthCalledWith(1, 'p1', '"v1"', undefined);
    expect(api.accept).toHaveBeenNthCalledWith(2, 'p2', '"v2"', { lng: 1, lat: 2 });
  });

  it('una propuesta ya decidida no se mueve, y enfocar solo cambia el foco', async () => {
    const store = makeStore();
    const api = proposalsApi();
    await store.getState().openProposals(api);
    await store.getState().discardProposal(api, 'p1');
    store.getState().moveProposal('p1', [1, 2]);
    expect(store.getState().proposals.moved).toEqual({});
    store.getState().focusProposal('p1');
    expect(store.getState().proposals.focusedId).toBe('p1');
    store.getState().focusProposal(null);
    expect(store.getState().proposals.focusedId).toBeNull();
  });

  it('cerrar el panel olvida el foco y los puntos movidos', async () => {
    const store = makeStore();
    await store.getState().openProposals(proposalsApi());
    store.getState().moveProposal('p1', [1, 2]);
    store.getState().closeProposals();
    expect(store.getState().proposals).toMatchObject({ open: false, focusedId: null, moved: {} });
  });

  describe('en bloque', () => {
    const batchOf = (...ids: string[]) => ({ ...BATCH, proposals: ids.map((id) => ({ ...PROPOSAL, id })) });
    const docWith = (version: string) => ({ kind: 'accepted', document: NEW_DOC, version, stopId: 'nueva' });

    it('aceptar las N encadena el ETag de cada respuesta en la siguiente', async () => {
      const store = makeStore();
      const accept = vi.fn().mockResolvedValueOnce(docWith('"v2"')).mockResolvedValueOnce(docWith('"v3"')).mockResolvedValueOnce(docWith('"v4"'));
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2', 'p3') }), accept });
      await store.getState().openProposals(api);
      await store.getState().acceptAllProposals(api);
      expect(accept.mock.calls.map((call) => [call[0], call[1]])).toEqual([['p1', '"v1"'], ['p2', '"v2"'], ['p3', '"v3"']]);
      const state = store.getState();
      expect(state.version).toBe('"v4"');
      expect(state.proposals.bulk).toBeNull();
      expect(state.proposals.notice).toBeNull();
      expect(state.proposals.batch?.proposals.map((p) => p.status)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED']);
    });

    it('se para en la primera que falla y dice cuántas entraron', async () => {
      const store = makeStore();
      const accept = vi
        .fn()
        .mockResolvedValueOnce(docWith('"v2"'))
        .mockResolvedValueOnce({ kind: 'invalid', errors: [{ pointer: '/country', message: 'Falta el país.' }], message: 'x' });
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2', 'p3') }), accept });
      await store.getState().openProposals(api);
      await store.getState().acceptAllProposals(api);
      expect(accept).toHaveBeenCalledTimes(2);
      const { proposals } = store.getState();
      expect(proposals.batch?.proposals.map((p) => p.status)).toEqual(['ACCEPTED', 'PENDING', 'PENDING']);
      expect(proposals.errors['p2']?.fields.country).toBe('Falta el país.');
      expect(proposals.notice).toBe('Se han aceptado 1 de 3 propuestas. Quedan 2 por revisar.');
      expect(proposals.bulk).toBeNull();
    });

    it('un 412 en mitad abre el aviso de conflicto y no sigue', async () => {
      const store = makeStore();
      const accept = vi.fn().mockResolvedValueOnce(docWith('"v2"')).mockResolvedValueOnce({ kind: 'conflict' });
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2', 'p3') }), accept });
      await store.getState().openProposals(api);
      await store.getState().acceptAllProposals(api);
      expect(accept).toHaveBeenCalledTimes(2);
      expect(store.getState().proposals.conflict).toBe(true);
    });

    it('con cambios sin guardar no acepta ninguna', async () => {
      const store = makeStore();
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2') }) });
      await store.getState().openProposals(api);
      store.getState().updateStop('a', { name: 'Otro' });
      await store.getState().acceptAllProposals(api);
      expect(api.accept).not.toHaveBeenCalled();
      expect(store.getState().proposals.bulk).toBeNull();
    });

    it('mientras dura una acción en bloque ningún guardado corre', async () => {
      const store = makeStore();
      let release: (value: unknown) => void = () => undefined;
      const gate = new Promise((resolve) => (release = resolve));
      const accept = vi.fn().mockReturnValueOnce(gate).mockResolvedValue(docWith('"v3"'));
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2') }), accept });
      await store.getState().openProposals(api);
      const running = store.getState().acceptAllProposals(api);
      store.getState().updateStop('a', { name: 'Otro' });
      const itinerary = spyApi();
      const tripApi = { patch: vi.fn(), load: vi.fn() } as never;
      await store.getState().save(itinerary);
      await store.getState().saveAll(itinerary, tripApi);
      await store.getState().overwrite(itinerary);
      expect(await store.getState().saveTripDetails(tripApi, { title: 'X' } as never)).toBeNull();
      expect(itinerary.put).not.toHaveBeenCalled();
      expect(itinerary.load).not.toHaveBeenCalled();
      expect(store.getState().saveStatus).toBe('idle');
      release(docWith('"v2"'));
      await running;
    });

    it('descartar todas llama una vez por propuesta y las deja descartadas', async () => {
      const store = makeStore();
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2') }) });
      await store.getState().openProposals(api);
      await store.getState().discardAllProposals(api);
      expect(api.discard).toHaveBeenCalledTimes(2);
      expect(store.getState().proposals.batch?.proposals.map((p) => p.status)).toEqual(['DISCARDED', 'DISCARDED']);
      expect(store.getState().proposals.notice).toBeNull();
    });

    it('descartar todas se para si una falla', async () => {
      const store = makeStore();
      const discard = vi.fn().mockResolvedValueOnce({ kind: 'discarded' }).mockResolvedValueOnce({ kind: 'failed', message: 'Error.' });
      const api = proposalsApi({ load: vi.fn().mockResolvedValue({ kind: 'loaded', batch: batchOf('p1', 'p2', 'p3') }), discard });
      await store.getState().openProposals(api);
      await store.getState().discardAllProposals(api);
      expect(discard).toHaveBeenCalledTimes(2);
      expect(store.getState().proposals.notice).toBe('Se han descartado 1 de 3 propuestas. Quedan 2 por revisar.');
    });
  });

  it('con cambios sin guardar no acepta', async () => {
    const store = makeStore();
    const api = proposalsApi();
    await store.getState().openProposals(api);
    store.getState().updateStop('a', { name: 'Otro' });
    await store.getState().acceptProposal(api, 'p1');
    expect(api.accept).not.toHaveBeenCalled();
  });

  it('un 412 abre el aviso de conflicto y no toca el borrador', async () => {
    const store = makeStore();
    const api = proposalsApi({ accept: vi.fn().mockResolvedValue({ kind: 'conflict' }) });
    await store.getState().openProposals(api);
    await store.getState().acceptProposal(api, 'p1');
    expect(store.getState().proposals).toMatchObject({ conflict: true, busyId: null });
    expect(store.getState().version).toBe('"v1"');
  });

  it('un 409 vuelve a leer el lote y avisa', async () => {
    const store = makeStore();
    const api = proposalsApi({ accept: vi.fn().mockResolvedValue({ kind: 'stale', message: 'Ya decidida.' }) });
    await store.getState().openProposals(api);
    await store.getState().acceptProposal(api, 'p1');
    expect(api.load).toHaveBeenCalledTimes(2);
    expect(store.getState().proposals.notice).toBe('Ya decidida.');
  });

  it('un 422 deja los errores en la propuesta y descartar la marca como descartada', async () => {
    const store = makeStore();
    const api = proposalsApi({ accept: vi.fn().mockResolvedValue({ kind: 'invalid', errors: [{ pointer: '/country', message: 'Falta el país.' }], message: 'x' }) });
    await store.getState().openProposals(api);
    await store.getState().acceptProposal(api, 'p1');
    expect(store.getState().proposals.errors['p1']?.fields.country).toBe('Falta el país.');
    await store.getState().discardProposal(api, 'p1');
    expect(store.getState().proposals.batch?.proposals[0]?.status).toBe('DISCARDED');
  });

  function spyApi() {
    return { put: vi.fn(), load: vi.fn() } satisfies ItineraryApi;
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const ACCEPTED = { kind: 'accepted' as const, document: NEW_DOC, version: '"v2"', stopId: 'nueva' };

  it('una edición durante el aceptar se conserva y la parada nueva entra en el borrador', async () => {
    const store = makeStore();
    const gate = deferred<AcceptResult>();
    const api = proposalsApi({ accept: vi.fn().mockReturnValue(gate.promise) });
    await store.getState().openProposals(api);
    const pending = store.getState().acceptProposal(api, 'p1');
    store.getState().updateStop('c', { name: 'Editada' });
    gate.resolve(ACCEPTED);
    await pending;
    const stops = store.getState().draft.chapters.flatMap((chapter) => chapter.stops);
    expect(stops.map((s) => s.id)).toContain('nueva');
    expect(stops.find((s) => s.id === 'c')?.name).toBe('Editada');
    expect(store.getState()).toMatchObject({ version: '"v2"', dirty: true });
  });

  it('mientras se acepta no se guarda ni se sobrescribe', async () => {
    const store = makeStore();
    const gate = deferred<AcceptResult>();
    const api = proposalsApi({ accept: vi.fn().mockReturnValue(gate.promise) });
    const itinerary = spyApi();
    await store.getState().openProposals(api);
    const pending = store.getState().acceptProposal(api, 'p1');
    store.getState().updateStop('c', { name: 'Editada' });
    await store.getState().save(itinerary);
    await store.getState().overwrite(itinerary);
    expect(itinerary.put).not.toHaveBeenCalled();
    expect(itinerary.load).not.toHaveBeenCalled();
    gate.resolve(ACCEPTED);
    await pending;
  });

  it('no acepta con un guardado en vuelo', async () => {
    const store = makeStore();
    const api = proposalsApi();
    await store.getState().openProposals(api);
    store.setState({ saveStatus: 'saving' });
    await store.getState().acceptProposal(api, 'p1');
    expect(api.accept).not.toHaveBeenCalled();
  });

  it('un 412 con cambios propios usa el conflicto del guardado y no el de recargar', async () => {
    const store = makeStore();
    const gate = deferred<AcceptResult>();
    const api = proposalsApi({ accept: vi.fn().mockReturnValue(gate.promise) });
    await store.getState().openProposals(api);
    const pending = store.getState().acceptProposal(api, 'p1');
    store.getState().updateStop('c', { name: 'Editada' });
    gate.resolve({ kind: 'conflict' });
    await pending;
    expect(store.getState().saveStatus).toBe('conflict');
    expect(store.getState().proposals.conflict).toBe(false);
  });

  it('recargar tras el conflicto no descarta cambios propios', async () => {
    const store = makeStore();
    const itinerary = spyApi();
    store.setState({ proposals: { ...store.getState().proposals, conflict: true } });
    store.getState().updateStop('c', { name: 'Editada' });
    await store.getState().reloadAfterProposalConflict(itinerary);
    expect(itinerary.load).not.toHaveBeenCalled();
    expect(store.getState().saveStatus).toBe('conflict');
    expect(store.getState().draft.chapters[1]?.stops[0]?.name).toBe('Editada');
  });

  it('una lectura vieja que llega tarde no pisa a la nueva', async () => {
    const store = makeStore();
    const first = deferred<BatchResult>();
    const stale = { ...BATCH, status: 'PENDING' as const, proposals: [] };
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce({ kind: 'loaded', batch: BATCH });
    const api = proposalsApi({ load });
    const slow = store.getState().refreshProposals(api);
    await store.getState().refreshProposals(api);
    expect(store.getState().proposals.status).toBe('ready');
    first.resolve({ kind: 'loaded', batch: stale });
    await slow;
    expect(store.getState().proposals.status).toBe('ready');
  });
});

describe('saveAll', () => {
  const TRIP = { id: 't', title: 'Islandia', description: null, idea: false, visibility: 'PRIVATE', startDate: null } as TripDetails;

  function setup() {
    const store = createEditorStore(DOC, '"v1"', undefined, {}, TRIP);
    const patches: { patch: TripPatch; version: string }[] = [];
    let reply: TripPatchResult = { kind: 'saved', trip: { ...TRIP, title: 'Nuevo' }, version: '"v2"' };
    const trips: TripApi = {
      patch: (patch, version) => {
        patches.push({ patch, version });
        return Promise.resolve(reply);
      },
      load: () => Promise.resolve({ kind: 'loaded', trip: { ...TRIP, title: 'Del servidor' }, version: '"v7"' }),
    };
    const itinerary = fakeApi();
    return { store, patches, trips, itinerary, reply: (r: TripPatchResult) => (reply = r) };
  }

  it('solo datos: solo el PATCH, y el estado queda limpio', async () => {
    const { store, patches, trips, itinerary } = setup();
    store.getState().setTripValue('title', 'Nuevo');
    expect(hasUnsaved(store.getState())).toBe(true);
    await store.getState().saveAll(itinerary.api, trips);
    expect(patches).toEqual([{ patch: { title: 'Nuevo' }, version: '"v1"' }]);
    expect(itinerary.puts).toHaveLength(0);
    expect(store.getState()).toMatchObject({ version: '"v2"', saveStatus: 'saved' });
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('solo itinerario: solo el PUT', async () => {
    const { store, patches, trips, itinerary } = setup();
    store.getState().updateStop('a', { name: 'X' });
    const saving = store.getState().saveAll(itinerary.api, trips);
    const put = await vi.waitFor(() => nextPut(itinerary.puts));
    expect(put.version).toBe('"v1"');
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v2"' });
    await saving;
    expect(patches).toHaveLength(0);
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('con los dos: PATCH y luego PUT con la versión que devolvió el PATCH', async () => {
    const { store, patches, trips, itinerary } = setup();
    store.getState().setTripValue('title', 'Nuevo');
    store.getState().updateStop('a', { name: 'X' });
    const saving = store.getState().saveAll(itinerary.api, trips);
    const put = await vi.waitFor(() => nextPut(itinerary.puts));
    expect(patches).toHaveLength(1);
    expect(put.version).toBe('"v2"');
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v3"' });
    await saving;
    expect(store.getState()).toMatchObject({ version: '"v3"', saveStatus: 'saved' });
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('con errores de validación no guarda nada y los enseña', async () => {
    const { store, patches, trips, itinerary } = setup();
    store.getState().setTripValue('title', '  ');
    store.getState().updateStop('a', { name: 'X' });
    await store.getState().saveAll(itinerary.api, trips);
    expect(patches).toHaveLength(0);
    expect(itinerary.puts).toHaveLength(0);
    expect(store.getState()).toMatchObject({ saveStatus: 'invalid', tripRevealErrors: true });
  });

  it('si el PATCH falla no se lanza el PUT', async () => {
    const { store, trips, itinerary, reply } = setup();
    reply({ kind: 'failed', message: 'Sin red.' });
    store.getState().setTripValue('title', 'Nuevo');
    store.getState().updateStop('a', { name: 'X' });
    await store.getState().saveAll(itinerary.api, trips);
    expect(itinerary.puts).toHaveLength(0);
    expect(store.getState().saveStatus).toBe('failed');
    expect(store.getState().saveMessage).toContain('datos del viaje');
    expect(hasUnsaved(store.getState())).toBe(true);
  });

  it('si el PUT falla tras el PATCH, los datos quedan guardados y no se reenvían', async () => {
    const { store, patches, trips, itinerary } = setup();
    store.getState().setTripValue('title', 'Nuevo');
    store.getState().updateStop('a', { name: 'X' });
    const saving = store.getState().saveAll(itinerary.api, trips);
    (await vi.waitFor(() => nextPut(itinerary.puts))).resolve({ kind: 'failed', message: 'Sin red.' });
    await saving;
    expect(store.getState().saveStatus).toBe('failed');
    expect(store.getState().saveMessage).toBe('Los datos del viaje se han guardado, pero la ruta no. Sin red.');
    expect(store.getState().dirty).toBe(true);
    expect(isTripDirty(store.getState().tripBase, store.getState().tripValues)).toBe(false);

    const retry = store.getState().saveAll(itinerary.api, trips);
    const put = await vi.waitFor(() => (itinerary.puts.length === 2 ? nextPut(itinerary.puts) : Promise.reject(new Error('aún'))));
    put.resolve({ kind: 'saved', document: savedFrom(put.input), version: '"v4"' });
    await retry;
    expect(patches).toHaveLength(1);
  });

  it('un 412 del PATCH relee el viaje, no lanza el PUT y el reintento usa la versión leída', async () => {
    const { store, patches, trips, itinerary, reply } = setup();
    reply({ kind: 'conflict' });
    store.getState().setTripValue('title', 'Nuevo');
    store.getState().updateStop('a', { name: 'X' });
    await store.getState().saveAll(itinerary.api, trips);
    expect(itinerary.puts).toHaveLength(0);
    expect(store.getState()).toMatchObject({ tripStatus: 'conflict', tripRetryVersion: '"v7"', saveStatus: 'failed' });

    reply({ kind: 'saved', trip: { ...TRIP, title: 'Nuevo' }, version: '"v8"' });
    const retry = store.getState().saveAll(itinerary.api, trips);
    const put = await vi.waitFor(() => nextPut(itinerary.puts));
    expect(patches[1]?.version).toBe('"v7"');
    // La versión compartida ya cambió: el PUT lleva la del itinerario y el servidor da 412 para que el usuario decida.
    expect(put.version).toBe('"v1"');
    put.resolve({ kind: 'conflict' });
    await retry;
    expect(store.getState().saveStatus).toBe('conflict');
  });
  it('si el PATCH de un reintento va bien y el PUT falla por red, el siguiente guardado sigue con la versión del itinerario', async () => {
    const { store, patches, trips, itinerary, reply } = setup();
    reply({ kind: 'conflict' });
    store.getState().setTripValue('title', 'Nuevo');
    store.getState().updateStop('a', { name: 'X' });
    await store.getState().saveAll(itinerary.api, trips);

    reply({ kind: 'saved', trip: { ...TRIP, title: 'Nuevo' }, version: '"v8"' });
    const retry = store.getState().saveAll(itinerary.api, trips);
    (await vi.waitFor(() => nextPut(itinerary.puts))).resolve({ kind: 'failed', message: 'Sin red.' });
    await retry;
    expect(store.getState().version).toBe('"v1"');

    const again = store.getState().saveAll(itinerary.api, trips);
    await vi.waitFor(() => expect(itinerary.puts).toHaveLength(2));
    expect(itinerary.puts[1]?.version).toBe('"v1"');
    expect(patches).toHaveLength(2);
    itinerary.puts[1]?.resolve({ kind: 'conflict' });
    await again;
  });
});
