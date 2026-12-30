import { describe, expect, it, vi } from 'vitest';
import { locateError, updateStop, type EditorError, type IdGenerator, type ItineraryDocument } from '@/lib/editor';
import { createEditorStore, currentLegs, nextStopDay, type EditorStore } from '@/lib/editorStore';
import { DOC, order, sequence, stop } from '@/lib/editorStore.fixtures';
import type { AcceptResult, BatchResult, ProposalsApi } from '@/lib/stopProposals';

function makeStore(newId: IdGenerator = sequence('n1', 'n2')): EditorStore {
  return createEditorStore(DOC, '"v1"', newId);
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
  function reject(store: EditorStore, errors: readonly EditorError[]): void {
    const { draft } = store.getState();
    store.setState({ serverErrors: errors.map((error) => ({ ...error, ...locateError(draft, error.pointer) })) });
  }

  function withErrors(): EditorStore {
    const store = makeStore();
    reject(store, [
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
    reject(store, [{ pointer: '/chapters', message: 'Vacío' }]);
    store.getState().addPlace({ name: 'Vik', country: 'IS', coords: [-19, 63] });
    expect(store.getState().serverErrors).toEqual([]);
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

describe('revealFirstError', () => {
  it('selecciona la primera parada con error y devuelve dónde está', () => {
    const store = makeStore();
    store.getState().updateStop('d', { title: '' });
    store.getState().updateStop('b', { country: 'islandia' });
    expect(store.getState().revealFirstError()).toMatchObject({ chapterId: 'norte', stopId: 'b' });
    expect(store.getState().selectedStopId).toBe('b');
  });

  it('un error de capítulo no cambia la selección', () => {
    const store = makeStore();
    store.getState().selectStop('c');
    store.getState().updateChapter('sur', { title: '' });
    expect(store.getState().revealFirstError()).toMatchObject({ chapterId: 'sur', stopId: null });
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
    await vi.waitFor(() => expect(api.accept).toHaveBeenCalled());
    store.getState().updateStop('c', { name: 'Editada' });
    gate.resolve(ACCEPTED);
    await pending;
    const stops = store.getState().draft.chapters.flatMap((chapter) => chapter.stops);
    expect(stops.map((s) => s.id)).toContain('nueva');
    expect(stops.find((s) => s.id === 'c')?.name).toBe('Editada');
    expect(store.getState()).toMatchObject({ version: '"v2"', dirty: true });
  });

  it('en un viaje vacío con una parada a medias, aceptar varias no duplica el capítulo', async () => {
    const server = (names: string[]) => ({
      chapters: [{ id: 'srv', title: 'Capítulo 1', subtitle: null, color: '#c2410c', stops: names.map((id, i) => stop(id, { arrivalMode: i === 0 ? null : 'car' })) }],
    });
    const accept = vi.fn()
      .mockResolvedValueOnce({ kind: 'accepted', document: server(['uno']), version: '"v2"', stopId: 'uno' })
      .mockResolvedValueOnce({ kind: 'accepted', document: server(['uno', 'dos']), version: '"v3"', stopId: 'dos' });
    const store = createEditorStore({ chapters: [] }, '"v1"', sequence('n1', 'n2'));
    const api = proposalsApi({ accept });
    await store.getState().openProposals(api);
    store.getState().addStopOnMap('');
    await store.getState().acceptProposal(api, 'p1');
    await store.getState().acceptProposal(api, 'p2');
    const { draft, saved } = store.getState();
    expect(draft.chapters.map((chapter) => chapter.id)).toEqual(['srv']);
    expect(draft.chapters[0]?.stops).toHaveLength(3);
    expect(saved.chapters[0]?.stops.map((s) => s.id)).toEqual(['uno', 'dos']);
  });

  it('un 412 con cambios propios usa el conflicto del guardado y no el de recargar', async () => {
    const store = makeStore();
    const gate = deferred<AcceptResult>();
    const api = proposalsApi({ accept: vi.fn().mockReturnValue(gate.promise) });
    await store.getState().openProposals(api);
    const pending = store.getState().acceptProposal(api, 'p1');
    await vi.waitFor(() => expect(api.accept).toHaveBeenCalled());
    store.getState().updateStop('c', { name: 'Editada' });
    gate.resolve({ kind: 'conflict' });
    await pending;
    expect(store.getState().saveStatus).toBe('conflict');
    expect(store.getState().proposals.conflict).toBe(false);
  });

  it('recargar tras el conflicto no descarta cambios propios', async () => {
    const store = makeStore();
    store.setState({ proposals: { ...store.getState().proposals, conflict: true } });
    store.getState().updateStop('c', { name: 'Editada' });
    await store.getState().reloadAfterProposalConflict();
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
