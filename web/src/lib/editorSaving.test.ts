import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS, MAX_WAIT_MS } from '@/lib/autosave';
import { chapterKey } from '@/lib/editor';
import { currentLegs, hasUnsaved, saveState, type EditorStore } from '@/lib/editorStore';
import { DOC, last, order, savedFrom, savingStore, stop, TRIP } from '@/lib/editorStore.fixtures';
import { LEGS_DELAYS } from '@/lib/legsPoll';
import type { ProposalsApi } from '@/lib/stopProposals';

const VIK = { name: 'Vík', country: 'IS', coords: [-19, 63.4] as [number, number] };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const rename = (store: EditorStore, id: string, name: string) => store.getState().updateStop(id, { name });

type Saving = ReturnType<typeof savingStore>;
/** El servidor acepta el último PUT tal como ha llegado. */
async function accept({ puts }: Pick<Saving, 'puts'>, version = '"v2"') {
  const put = last(puts);
  put.resolve({ kind: 'saved', document: savedFrom(put.body), version });
  await pass(0);
}

describe('cuándo se guarda', () => {
  it('un momento después del último cambio, con If-Match: dos cambios seguidos, un solo PUT', async () => {
    const saving = savingStore();
    const { store, puts, patches } = saving;
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS - 1);
    rename(store, 'd', 'Hella');
    await pass(IDLE_MS - 1);
    expect(puts).toHaveLength(0);
    expect(saveState(store.getState())).toBe('saving');
    await pass(1);
    expect(puts).toHaveLength(1);
    expect(last(puts)).toMatchObject({ version: '"v1"', body: { chapters: [{}, { stops: [{ name: 'Vik' }, { name: 'Hella' }] }] } });
    await accept(saving);
    expect(store.getState()).toMatchObject({ version: '"v2"', dirty: false });
    expect(saveState(store.getState())).toBe('saved');
    await pass(60_000);
    expect(puts).toHaveLength(1);
    expect(patches).toHaveLength(0);
  });

  it('escribiendo sin parar, como mucho cada 10 segundos', async () => {
    const { store, puts } = savingStore();
    for (let ms = 0; ms < MAX_WAIT_MS; ms += 500) {
      expect(puts).toHaveLength(0);
      rename(store, 'c', `Vik ${ms}`);
      await pass(500);
    }
    expect(puts).toHaveLength(1);
  });

  it('volver a lo guardado antes de que salte no envía nada', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    rename(store, 'c', 'C');
    await pass(IDLE_MS * 2);
    expect(puts).toHaveLength(0);
    expect(saveState(store.getState())).toBe('saved');
  });

  it('flush guarda ya y espera también a lo escrito mientras tanto', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    rename(store, 'c', 'Vik');
    let done = false;
    void store.getState().flush().then(() => (done = true));
    await pass(0);
    rename(store, 'd', 'Hella');
    await accept(saving);
    expect(puts).toHaveLength(2);
    expect(done).toBe(false);
    await accept(saving, '"v3"');
    expect(done).toBe(true);
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('al cerrar el editor no quedan temporizadores, y volver a abrirlo sigue guardando', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    store.getState().connect()();
    expect(vi.getTimerCount()).toBe(0);
    rename(store, 'c', 'Vík');
    await pass(MAX_WAIT_MS);
    expect(puts).toHaveLength(0);
    store.getState().connect();
    await pass(IDLE_MS);
    expect(puts).toHaveLength(1);
  });

  it('PATCH de los datos y luego PUT de la ruta, con la versión que deja el primero', async () => {
    const saving = savingStore();
    const { store, puts, patches } = saving;
    store.getState().setTripValue('title', 'Noruega ');
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    expect(patches).toHaveLength(1);
    expect(last(patches)).toMatchObject({ version: '"v1"', body: { title: 'Noruega' } });
    expect(puts).toHaveLength(0);
    last(patches).resolve({ kind: 'saved', trip: { ...TRIP, title: 'Noruega' }, version: '"v2"' });
    await pass(0);
    expect(last(puts).version).toBe('"v2"');
    await accept(saving, '"v3"');
    expect(store.getState()).toMatchObject({ version: '"v3"', saveStatus: 'idle' });
    // El espacio que se acaba de escribir no se toca: puede venir otra palabra detrás.
    expect(store.getState().tripValues.title).toBe('Noruega ');
    expect(hasUnsaved(store.getState())).toBe(false);
  });
});

describe('la respuesta', () => {
  it('no pisa lo escrito después de enviarla, aunque llegue tarde', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().addPlace(VIK);
    await pass(IDLE_MS);
    store.getState().selectStop('n1');
    store.getState().updateStop('n1', { body: 'Playa negra' });
    // Pasa el tiempo con el primero en vuelo: no sale otro.
    await pass(MAX_WAIT_MS * 2);
    expect(puts).toHaveLength(1);
    await accept(saving);
    expect(store.getState()).toMatchObject({ version: '"v2"', selectedStopId: 'n1' });
    expect(store.getState().draft.chapters[1]?.stops.at(-1)).toMatchObject({ body: 'Playa negra', slug: 'vik' });
    await pass(IDLE_MS);
    expect(puts).toHaveLength(2);
    expect(last(puts).version).toBe('"v2"');
    expect(last(puts).body.chapters[1]?.stops.at(-1)).toMatchObject({ slug: 'vik', body: 'Playa negra' });
  });

  it('un capítulo nuevo recibe su id sin duplicarse y sin que su formulario se remonte', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().splitChapter('d');
    const before = store.getState().draft.chapters[2];
    await pass(IDLE_MS);
    expect(last(puts).body.chapters[2]?.id).toBeUndefined();
    await accept(saving);
    const after = store.getState().draft.chapters[2];
    expect(after).toMatchObject({ id: 'srv-2', isNew: false });
    expect(after && chapterKey(after)).toBe(before?.id);
    store.getState().updateChapter('srv-2', { title: 'Este' });
    await pass(IDLE_MS);
    expect(last(puts).body.chapters.map((c) => c.id)).toEqual(['norte', 'sur', 'srv-2']);
    expect(last(puts).body.chapters[2]).not.toHaveProperty('localId');
  });

  it('un slug asignado por el servidor se conserva y una segunda parada igual lleva otro', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().addPlace(VIK);
    await pass(IDLE_MS);
    const put = last(puts);
    const document = savedFrom(put.body);
    const added = document.chapters[1]?.stops.at(-1);
    if (added !== undefined) added.slug = 'vik-del-servidor';
    put.resolve({ kind: 'saved', document, version: '"v2"' });
    await pass(0);
    store.getState().addPlace(VIK);
    await pass(IDLE_MS);
    const slugs = last(puts).body.chapters.flatMap((c) => c.stops.map((s) => s.slug));
    expect(slugs).toEqual(['a', 'b', 'c', 'd', 'vik-del-servidor', 'vik']);
  });

  it('deshacer sigue disponible después de guardar', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().removeStop('b');
    await pass(IDLE_MS);
    await accept(saving);
    expect(store.getState().removed?.stop.id).toBe('b');
    store.getState().undoRemove();
    expect(order(store)).toEqual([['a', 'b'], ['c', 'd']]);
    await pass(IDLE_MS);
    expect(last(puts).body.chapters[0]?.stops.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('el capítulo que se queda sin paradas se borra en el servidor y, al deshacer, vuelve como nuevo', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().removeStop('c');
    store.getState().removeStop('d');
    await pass(IDLE_MS);
    expect(last(puts).body.chapters.map((c) => c.id)).toEqual(['norte']);
    await accept(saving);
    store.getState().undoRemove();
    expect(order(store)).toEqual([['a', 'b'], ['d']]);
    expect(store.getState().draft.chapters[1]).toMatchObject({ title: 'Sur', isNew: true });
  });

  it('quitar una parada de un capítulo nuevo y guardar: deshacer la devuelve al capítulo ya guardado', async () => {
    const saving = savingStore();
    const { store } = saving;
    store.getState().splitChapter('b');
    store.getState().moveStopToChapter('c', 'n1');
    store.getState().removeStop('b');
    await pass(IDLE_MS);
    await accept(saving);
    const count = store.getState().draft.chapters.length;
    store.getState().undoRemove();
    expect(store.getState().draft.chapters).toHaveLength(count);
    expect(store.getState().draft.chapters[1]?.stops.map((s) => s.id)).toEqual(['b', 'c']);
  });
});

describe('lo que está a medias', () => {
  it('una parada nueva sin colocar no bloquea el resto y entra en cuanto se coloca', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().addStopOnMap('Mirador');
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    expect(last(puts).body.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'D']);
    await accept(saving);
    expect(saveState(store.getState())).toBe('incomplete');
    expect(hasUnsaved(store.getState())).toBe(true);
    expect(store.getState().selectedStopId).toBe('n1');
    await pass(60_000);
    expect(puts).toHaveLength(1);
    store.getState().placeSelected([-19, 63]);
    await pass(IDLE_MS);
    expect(last(puts).body.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'D', 'Mirador']);
    await accept(saving, '"v3"');
    expect(saveState(store.getState())).toBe('saved');
  });

  it('un título vacío conserva el guardado; el resto de datos entra', async () => {
    const { store, patches } = savingStore();
    store.getState().setTripValue('title', '');
    store.getState().setTripValue('description', 'Dos semanas');
    await pass(IDLE_MS);
    expect(last(patches).body).toEqual({ description: 'Dos semanas' });
    last(patches).resolve({ kind: 'saved', trip: { ...TRIP, description: 'Dos semanas' }, version: '"v2"' });
    await pass(60_000);
    expect(patches).toHaveLength(1);
    expect(store.getState().tripValues.title).toBe('');
    expect(saveState(store.getState())).toBe('incomplete');
  });

  it('un viaje que se queda sin paradas no se envía y se señala; uno que nunca las tuvo está guardado', async () => {
    const { store, puts } = savingStore();
    for (const id of ['a', 'b', 'c', 'd']) store.getState().removeStop(id);
    await pass(MAX_WAIT_MS);
    expect(puts).toHaveLength(0);
    expect(saveState(store.getState())).toBe('incomplete');

    const empty = savingStore({ chapters: [] });
    empty.store.getState().addPlace(VIK);
    empty.store.getState().removeStop('n2');
    expect(saveState(empty.store.getState())).toBe('saved');
  });

  it('revealFirstError enseña lo que falta y deja de hacerlo al completarlo', async () => {
    const { store } = savingStore();
    store.getState().addStopOnMap('Mirador');
    store.getState().selectStop(null);
    expect(store.getState().revealErrors).toBe(false);
    expect(store.getState().revealFirstError()).toMatchObject({ stopId: 'n1' });
    expect(store.getState()).toMatchObject({ revealErrors: true, selectedStopId: 'n1' });
    store.getState().placeSelected([-19, 63]);
    expect(store.getState().revealErrors).toBe(false);
  });
});

describe('cuando no entra', () => {
  const down = { kind: 'failed', message: 'x', retry: { afterMs: null } } as const;

  it('un 5xx reintenta con espera creciente y se recupera, con lo último escrito', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve(down);
    await pass(0);
    expect(saveState(store.getState())).toBe('failed');
    expect(store.getState().draft.chapters[1]?.stops[0]?.name).toBe('Vik');
    await pass(2000);
    expect(puts).toHaveLength(2);
    // El reintento solo no cambia lo que se ve.
    expect(saveState(store.getState())).toBe('failed');
    last(puts).reject(new TypeError('Failed to fetch'));
    await pass(3999);
    rename(store, 'd', 'Hella');
    expect(puts).toHaveLength(2);
    await pass(1);
    expect(puts).toHaveLength(3);
    expect(last(puts).body.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'Hella']);
    await accept(saving);
    expect(store.getState()).toMatchObject({ saveStatus: 'idle', saveMessage: null, dirty: false });
  });

  it('si lo que no llegó se deshace o se queda a medias, ya no dice que no se ha guardado', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve(down);
    await pass(0);
    rename(store, 'c', '');
    expect(saveState(store.getState())).toBe('incomplete');
    rename(store, 'c', 'C');
    expect(saveState(store.getState())).toBe('saved');
    await pass(60_000);
    expect(puts).toHaveLength(1);
  });

  it('al volver la conexión no espera al siguiente intento', async () => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const { store, puts } = savingStore();
    store.getState().connect();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve(down);
    await pass(0);
    page.dispatchEvent(new Event('online'));
    await pass(0);
    expect(puts).toHaveLength(2);
  });

  it('un 429 respeta la espera, también al pulsar «Reintentar» o al salir', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve({ ...down, retry: { afterMs: 30_000 } });
    await pass(0);
    store.getState().retrySave();
    await store.getState().flush();
    await pass(29_000);
    expect(puts).toHaveLength(1);
    expect(saveState(store.getState())).toBe('failed');
    await pass(1000);
    expect(puts).toHaveLength(2);
  });

  it('un 422 se enseña en su campo, no se repite, y lo demás entra con ese campo como estaba', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    rename(store, 'd', 'Un nombre larguísimo');
    rename(store, 'c', 'Vik');
    store.getState().selectStop('a');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'invalid', errors: [{ pointer: '/chapters/1/stops/1/name', message: 'Máximo 200.' }], message: 'No válido' });
    await pass(0);
    expect(store.getState().serverErrors).toMatchObject([{ chapterId: 'sur', stopId: 'd', field: 'name' }]);
    // Guardar solo no abre otra parada.
    expect(store.getState().selectedStopId).toBe('a');
    await pass(IDLE_MS);
    expect(puts).toHaveLength(2);
    expect(last(puts).body.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'D']);
    await accept(saving);
    await pass(60_000);
    expect(puts).toHaveLength(2);
    expect(store.getState().serverErrors).toHaveLength(1);
    expect(saveState(store.getState())).toBe('incomplete');
    rename(store, 'd', 'Hella');
    await pass(IDLE_MS);
    expect(last(puts).body.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'Hella']);
  });

  it('un rechazo sin campo se dice, no se repite solo y sí con «Reintentar» o al cambiar algo', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'failed', message: 'No tienes permiso.' });
    await pass(60_000);
    expect(puts).toHaveLength(1);
    expect(store.getState()).toMatchObject({ saveStatus: 'failed', saveMessage: 'No tienes permiso.' });
    store.getState().retrySave();
    await pass(0);
    expect(puts).toHaveLength(2);
    last(puts).resolve({ kind: 'failed', message: 'No tienes permiso.' });
    await pass(0);
    rename(store, 'c', 'Vík');
    await pass(IDLE_MS);
    expect(puts).toHaveLength(3);
  });

  it('un campo del viaje rechazado no frena la ruta ni se repite', async () => {
    const saving = savingStore();
    const { store, puts, patches } = saving;
    store.getState().setTripValue('startDate', '2026-05-01');
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(patches).resolve({ kind: 'invalid', fields: { startDate: 'No es válida.' }, message: null });
    await pass(0);
    await accept(saving);
    await pass(60_000);
    expect([patches.length, puts.length]).toEqual([1, 1]);
    expect(store.getState().tripFields).toEqual({ startDate: 'No es válida.' });
    expect(saveState(store.getState())).toBe('incomplete');
  });

  it('si el PUT falla tras el PATCH, los datos quedan guardados y no se reenvían', async () => {
    const { store, puts, patches } = savingStore();
    store.getState().setTripValue('title', 'Noruega');
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(patches).resolve({ kind: 'saved', trip: { ...TRIP, title: 'Noruega' }, version: '"v2"' });
    await pass(0);
    last(puts).resolve(down);
    await pass(2000);
    expect(patches).toHaveLength(1);
    expect(puts).toHaveLength(2);
    expect(last(puts).version).toBe('"v2"');
  });
});

describe('lo que cambia con el guardado en vuelo', () => {
  const chapterIds = ({ puts }: Pick<Saving, 'puts'>) => last(puts).body.chapters.map((c) => c.id);

  it('deshacer un capítulo quitado antes de la respuesta lo envía como nuevo', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().removeStop('c');
    store.getState().removeStop('d');
    await pass(IDLE_MS);
    store.getState().undoRemove();
    await accept(saving);
    expect(store.getState().draft.chapters[1]).toMatchObject({ title: 'Sur', isNew: true });
    await pass(IDLE_MS);
    expect(puts).toHaveLength(2);
    expect(chapterIds(saving)).toEqual(['norte', undefined]);
    await accept(saving, '"v3"');
    expect(store.getState().draft.chapters[1]).toMatchObject({ id: 'srv-1', isNew: false });
    expect(saveState(store.getState())).toBe('saved');
  });

  it('un capítulo que solo tiene una parada sin colocar no se envía y luego entra como nuevo', async () => {
    const saving = savingStore();
    const { store } = saving;
    store.getState().addStopOnMap('Mirador');
    store.getState().removeStop('c');
    store.getState().removeStop('d');
    await pass(IDLE_MS);
    expect(chapterIds(saving)).toEqual(['norte']);
    await accept(saving);
    store.getState().updateStop('n1', { coords: [-18, 63] });
    await pass(IDLE_MS);
    expect(chapterIds(saving)).toEqual(['norte', undefined]);
  });

  it('salir tras deshacer espera al guardado en vuelo y guarda también lo deshecho', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    store.getState().removeStop('b');
    await pass(IDLE_MS);
    store.getState().undoRemove();
    // El borrador vuelve a ser el de antes, pero el servidor está a punto de quedarse sin `b`.
    expect(store.getState().dirty).toBe(false);
    expect(hasUnsaved(store.getState())).toBe(true);
    expect(saveState(store.getState())).toBe('saving');
    let left = false;
    void store.getState().flush().then(() => (left = true));
    await accept(saving);
    expect(left).toBe(false);
    expect(puts).toHaveLength(2);
    expect(last(puts).body.chapters[0]?.stops.map((s) => s.id)).toEqual(['a', 'b']);
    await accept(saving, '"v3"');
    expect(left).toBe(true);
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('un 422 en un campo que no se había tocado se señala allí, sin decir que falla el guardado', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'invalid', errors: [{ pointer: '/chapters/1/stops/1/name', message: 'No se admite.' }], message: 'No válido' });
    await pass(60_000);
    expect(puts).toHaveLength(1);
    expect(saveState(store.getState())).toBe('incomplete');
    expect(hasUnsaved(store.getState())).toBe(true);
  });

  it('un 422 que no es de ningún campo editable queda «Sin guardar», también si luego entra otra cosa', async () => {
    const { store, puts, patches } = savingStore();
    store.getState().addStopOnMap('A medias');
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'invalid', errors: [{ pointer: '/chapters/1/id', message: 'No existe.' }], message: 'No válido' });
    await pass(60_000);
    expect(puts).toHaveLength(1);
    expect(store.getState()).toMatchObject({ saveMessage: 'No válido', serverErrors: [] });
    expect(saveState(store.getState())).toBe('failed');
    expect(hasUnsaved(store.getState())).toBe(true);
    store.getState().setTripValue('title', 'Noruega');
    await pass(IDLE_MS);
    last(patches).resolve({ kind: 'saved', trip: { ...TRIP, title: 'Noruega' }, version: '"v2"' });
    await pass(0);
    expect(puts).toHaveLength(1);
    expect(saveState(store.getState())).toBe('failed');
  });

  it('con un reintento lejano, deshacer lo pendiente y editar otra cosa no lo espera', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    for (const wait of [2000, 4000, 8000, 16_000, 32_000]) {
      last(puts).resolve({ kind: 'failed', message: 'x', retry: { afterMs: null } });
      await pass(wait);
    }
    last(puts).resolve({ kind: 'failed', message: 'x', retry: { afterMs: null } });
    await pass(0);
    const sent = puts.length;
    rename(store, 'c', 'C');
    rename(store, 'd', 'Hella');
    await pass(IDLE_MS);
    expect(puts).toHaveLength(sent + 1);
  });

  it('esa otra cosa sí espera lo que haya pedido un 429', async () => {
    const { store, puts } = savingStore();
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'failed', message: 'x', retry: { afterMs: 30_000 } });
    await pass(0);
    rename(store, 'c', 'C');
    rename(store, 'd', 'Hella');
    await pass(29_999);
    expect(puts).toHaveLength(1);
    await pass(1);
    expect(puts).toHaveLength(2);
  });
});

describe('conflicto (412)', () => {
  const OTHER = { chapters: DOC.chapters.slice(1) };

  async function conflicted() {
    const saving = savingStore();
    const { store, puts, current } = saving;
    current.route = { kind: 'loaded', document: OTHER, version: '"v9"' };
    rename(store, 'd', 'Hella');
    store.getState().selectStop('a');
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'conflict' });
    await pass(0);
    return saving;
  }

  it('para el autoguardado hasta que se elige', async () => {
    const { store, puts } = await conflicted();
    expect(saveState(store.getState())).toBe('conflict');
    rename(store, 'c', 'Vik');
    await store.getState().flush();
    await pass(60_000);
    expect(puts).toHaveLength(1);
  });

  it('recargar descarta lo escrito, también los datos del viaje, y sigue guardando', async () => {
    const { store, puts, current } = await conflicted();
    current.trip = { kind: 'loaded', trip: { ...TRIP, title: 'Del servidor' }, version: '"v9"' };
    store.getState().setTripValue('title', 'Mío');
    await store.getState().reloadSaved();
    expect(store.getState()).toMatchObject({ saveStatus: 'idle', dirty: false, version: '"v9"', selectedStopId: null, removed: null });
    expect(store.getState().tripValues.title).toBe('Del servidor');
    expect(order(store)).toEqual([['c', 'd']]);
    rename(store, 'c', 'Vik');
    await pass(IDLE_MS);
    expect(last(puts).version).toBe('"v9"');
  });

  it('lo que se escribe mientras se recarga no se descarta: vuelve a preguntar', async () => {
    const { store, puts } = await conflicted();
    const reloading = store.getState().reloadSaved();
    rename(store, 'c', 'Vik');
    store.getState().setTripValue('title', 'Mío');
    await reloading;
    expect(store.getState()).toMatchObject({ saveStatus: 'conflict', tripValues: { title: 'Mío' } });
    expect(store.getState().draft.chapters[1]?.stops.map((s) => s.name)).toEqual(['Vik', 'Hella']);
    await pass(60_000);
    expect(puts).toHaveLength(1);
  });

  it('tras sobrescribir, deshacer devuelve como nuevo un capítulo que allí ya no está', async () => {
    const { store, puts } = await conflicted();
    store.getState().removeStop('a');
    store.getState().removeStop('b');
    void store.getState().overwrite();
    // La respuesta aún no ha llegado: solo se sabe lo que se acaba de leer.
    await pass(0);
    expect(puts).toHaveLength(2);
    expect(store.getState().removed?.chapter).toMatchObject({ id: 'norte', isNew: true });
  });

  it('sobrescribir envía lo mío con la versión actual y crea de nuevo los capítulos que ya no están', async () => {
    const saving = await conflicted();
    const { store, puts } = saving;
    void store.getState().overwrite();
    await pass(0);
    expect(puts).toHaveLength(2);
    expect(last(puts).version).toBe('"v9"');
    expect(last(puts).body.chapters.map((c) => c.id)).toEqual([undefined, 'sur']);
    expect(last(puts).body.chapters.flatMap((c) => c.stops.map((s) => s.name))).toEqual(['A', 'B', 'C', 'Hella']);
    await accept(saving, '"v10"');
    expect(store.getState()).toMatchObject({ saveStatus: 'idle', dirty: false, version: '"v10"' });
  });

  it('un 412 en los datos no pisa la ruta de la otra pestaña ni los campos que no he tocado', async () => {
    const { store, puts, patches, current } = savingStore();
    current.route = { kind: 'loaded', document: OTHER, version: '"v9"' };
    current.trip = { kind: 'loaded', trip: { ...TRIP, description: 'De la otra' }, version: '"v9"' };
    store.getState().setTripValue('title', 'Mío');
    await pass(IDLE_MS);
    last(patches).resolve({ kind: 'conflict' });
    await pass(0);
    expect(saveState(store.getState())).toBe('conflict');
    void store.getState().overwrite();
    await pass(0);
    expect(last(patches)).toMatchObject({ version: '"v9"', body: { title: 'Mío' } });
    expect(last(patches).body).not.toHaveProperty('description');
    last(patches).resolve({ kind: 'saved', trip: { ...TRIP, title: 'Mío', description: 'De la otra' }, version: '"v10"' });
    await pass(IDLE_MS);
    expect(puts).toHaveLength(0);
    expect(order(store)).toEqual([['c', 'd']]);
  });

  it('si no se puede leer la versión actual, sigue en conflicto con el mensaje', async () => {
    const { store, current } = await conflicted();
    current.route = { kind: 'failed', message: 'No se ha podido leer' };
    await store.getState().reloadSaved();
    expect(store.getState()).toMatchObject({ saveStatus: 'conflict', saveMessage: 'No se ha podido leer', dirty: true });
  });
});

describe('visibilidad', () => {
  const LINKED = { ...TRIP, visibility: 'LINK' as const };

  it('espera al guardado en vuelo y guarda antes lo pendiente', async () => {
    const saving = savingStore();
    const { store, puts, patches } = saving;
    rename(store, 'c', 'Vik');
    const changed = store.getState().saveTripDetails({ visibility: 'LINK' });
    await pass(0);
    expect(store.getState().tripStatus).toBe('saving');
    expect([puts.length, patches.length]).toEqual([1, 0]);
    await accept(saving);
    expect(last(patches)).toMatchObject({ version: '"v2"', body: { visibility: 'LINK' } });
    // Mientras tanto, lo que se escribe espera.
    rename(store, 'd', 'Hella');
    await pass(MAX_WAIT_MS);
    expect(puts).toHaveLength(1);
    last(patches).resolve({ kind: 'saved', trip: LINKED, version: '"v3"' });
    expect(await changed).toEqual(LINKED);
    await pass(IDLE_MS);
    expect(last(puts).version).toBe('"v3"');
  });

  it('no se cambia si antes no se ha podido guardar, y un 412 abre el conflicto', async () => {
    const { store, puts, patches } = savingStore();
    rename(store, 'c', 'Vik');
    const blocked = store.getState().saveTripDetails({ visibility: 'LINK' });
    await pass(0);
    last(puts).resolve({ kind: 'failed', message: 'x', retry: { afterMs: null } });
    expect(await blocked).toBeNull();
    expect(patches).toHaveLength(0);
    expect(store.getState()).toMatchObject({ tripStatus: 'failed' });

    const other = savingStore();
    const conflict = other.store.getState().saveTripDetails({ visibility: 'LINK' });
    await pass(0);
    last(other.patches).resolve({ kind: 'conflict' });
    expect(await conflict).toBeNull();
    expect(other.store.getState()).toMatchObject({ saveStatus: 'conflict', tripStatus: 'idle' });
  });

  describe('retirado con el editor abierto', () => {
    const OPEN = { ...TRIP, visibility: 'PUBLIC' as const, withdrawnAt: null, version: 1 };
    const withdrawn = (version: number) => ({
      kind: 'loaded' as const,
      trip: { ...OPEN, visibility: 'PRIVATE' as const, withdrawnAt: '2026-12-20T10:00:00Z', version },
      version: `"${version}"`,
    });
    function opened() {
      const saving = savingStore();
      saving.store.setState({ tripBase: OPEN, version: '"1"' });
      return saving;
    }
    async function publish({ store, patches }: Saving) {
      const changing = store.getState().saveTripDetails({ visibility: 'LINK' });
      await pass(0);
      last(patches).resolve({ kind: 'conflict' });
      return changing;
    }

    it('el 412 por la retirada no es un conflicto, y lo que se escribe después se guarda', async () => {
      const saving = opened();
      saving.current.trip = withdrawn(2);
      expect(await publish(saving)).toBeNull();
      expect(saving.store.getState()).toMatchObject({
        saveStatus: 'idle', tripStatus: 'idle', version: '"2"', tripBase: { visibility: 'PRIVATE', withdrawnAt: '2026-12-20T10:00:00Z' },
      });
      rename(saving.store, 'c', 'Vik');
      await pass(IDLE_MS);
      expect(last(saving.puts).version).toBe('"2"');
    });

    it('si además ha guardado otro, dice la retirada y el siguiente guardado avisa del conflicto', async () => {
      const saving = opened();
      saving.current.trip = withdrawn(3);
      expect(await publish(saving)).toBeNull();
      expect(saving.store.getState()).toMatchObject({ version: '"1"', tripBase: { visibility: 'PRIVATE', withdrawnAt: '2026-12-20T10:00:00Z' } });
    });

    it('al abrir «Compartir» se sabe sin chocar con lo escrito a medias, que se guarda después', async () => {
      const saving = opened();
      saving.current.trip = withdrawn(2);
      rename(saving.store, 'c', 'Vik');
      await saving.store.getState().checkWithdrawal();
      expect(saving.puts).toHaveLength(0);
      expect(saving.store.getState()).toMatchObject({ version: '"2"', dirty: true, tripBase: { withdrawnAt: '2026-12-20T10:00:00Z' } });
      await pass(IDLE_MS);
      expect(last(saving.puts)).toMatchObject({ version: '"2"', body: { chapters: [{}, { stops: [{ name: 'Vik' }, {}] }] } });
    });

    it('si el conflicto ya estaba abierto, se sabe el motivo y el conflicto sigue', async () => {
      const saving = opened();
      saving.store.setState({ saveStatus: 'conflict' });
      saving.current.trip = withdrawn(2);
      expect(await saving.store.getState().saveTripDetails({ visibility: 'PUBLIC' })).toBeNull();
      expect(saving.store.getState()).toMatchObject({ saveStatus: 'conflict', version: '"1"', tripBase: { withdrawnAt: '2026-12-20T10:00:00Z' } });
    });

    it('cuando lo permiten, al volver a mirar se puede publicar; sin poder leer no cambia nada', async () => {
      const { store, current } = opened();
      const marked = withdrawn(2).trip;
      store.setState({ tripBase: marked, version: '"2"' });
      current.trip = { kind: 'failed', message: 'x' };
      await store.getState().checkWithdrawal();
      expect(store.getState().tripBase).toBe(marked);
      current.trip = { kind: 'loaded', trip: { ...marked, withdrawnAt: null }, version: '"2"' };
      await store.getState().checkWithdrawal();
      expect(store.getState()).toMatchObject({ version: '"2"', saveStatus: 'idle', tripBase: { withdrawnAt: null } });
    });
  });

  it('dice por qué no se ha podido: sin verificar, sin red o sin validar', async () => {
    const { store, patches } = savingStore();
    const answer = async (result: Parameters<(typeof patches)[number]['resolve']>[0]) => {
      const changing = store.getState().saveTripDetails({ visibility: 'PUBLIC' });
      await pass(0);
      last(patches).resolve(result);
      expect(await changing).toBeNull();
      return store.getState();
    };
    expect(await answer({ kind: 'unverified' })).toMatchObject({ tripStatus: 'unverified' });
    expect(await answer({ kind: 'invalid', fields: { visibility: 'No.' }, message: null })).toMatchObject({ tripStatus: 'failed', tripMessage: 'No.' });
    expect(await answer({ kind: 'failed', message: 'Sin red.' })).toMatchObject({ tripStatus: 'failed', tripMessage: 'Sin red.' });
  });
  describe('cambio sin respuesta', () => {
    const cut = () => new TypeError('Failed to fetch');

    async function lose(saving: Saving) {
      const changing = saving.store.getState().saveTripDetails({ visibility: 'LINK' });
      await pass(0);
      last(saving.patches).reject(cut());
      await pass(0);
      return changing;
    }
    /** El PATCH había entrado: el servidor tiene la visibilidad y la versión nuevas. */
    const entered = ({ current }: Saving) => {
      current.route = { kind: 'loaded', document: DOC, version: '"v2"' };
      current.trip = { kind: 'loaded', trip: LINKED, version: '"v2"' };
    };
    const unreadable = ({ current }: Saving) => {
      current.trip = { kind: 'failed', message: 'x' };
    };

    it('si había entrado, al releer se da por cambiado y la siguiente escritura no choca', async () => {
      const saving = savingStore();
      entered(saving);
      expect(await lose(saving)).toEqual(LINKED);
      expect(saving.store.getState()).toMatchObject({ version: '"v2"', tripStatus: 'idle', visibilityUnknown: false, saveStatus: 'idle' });
    });

    it('si no había entrado, enseña la que hay y lo dice', async () => {
      const saving = savingStore();
      saving.current.route = { kind: 'loaded', document: DOC, version: '"v1"' };
      saving.current.trip = { kind: 'loaded', trip: TRIP, version: '"v1"' };
      expect(await lose(saving)).toBeNull();
      expect(saving.store.getState()).toMatchObject({ version: '"v1"', tripStatus: 'failed', visibilityUnknown: false, pending: false });
    });

    it('sin poder releer no se sabe, y elegir «Privado» adopta lo que había entrado antes de pedirlo', async () => {
      const saving = savingStore();
      const { store, patches } = saving;
      unreadable(saving);
      expect(await lose(saving)).toBeNull();
      expect(store.getState()).toMatchObject({ visibilityUnknown: true, saveStatus: 'idle', pending: false });
      // Ni se reenvía solo.
      await pass(MAX_WAIT_MS);
      expect(patches).toHaveLength(1);

      entered(saving);
      const chosen = store.getState().saveTripDetails({ visibility: 'PRIVATE' });
      await pass(0);
      last(patches).resolve({ kind: 'conflict' });
      await pass(0);
      expect(last(patches)).toMatchObject({ version: '"v2"', body: { visibility: 'PRIVATE' } });
      last(patches).resolve({ kind: 'saved', trip: TRIP, version: '"v3"' });
      expect(await chosen).toEqual(TRIP);
      expect(store.getState()).toMatchObject({ version: '"v3"', visibilityUnknown: false, saveStatus: 'idle' });
    });

    it('el 412 del guardado automático no es un conflicto y lo escrito se conserva', async () => {
      const saving = savingStore();
      const { store, puts } = saving;
      unreadable(saving);
      await lose(saving);
      entered(saving);
      rename(store, 'c', 'Vik');
      await pass(IDLE_MS);
      last(puts).resolve({ kind: 'conflict' });
      await pass(MAX_WAIT_MS);
      expect(last(puts).version).toBe('"v2"');
      await accept(saving, '"v3"');
      expect(store.getState()).toMatchObject({ saveStatus: 'idle', visibilityUnknown: false, dirty: false });
      expect(store.getState().tripBase?.visibility).toBe('LINK');
    });

    it('si ha guardado otro, el 412 sigue siendo un conflicto', async () => {
      const saving = savingStore();
      unreadable(saving);
      await lose(saving);
      entered(saving);
      saving.current.trip = { kind: 'loaded', trip: { ...LINKED, title: 'De otro' }, version: '"v2"' };
      const chosen = saving.store.getState().saveTripDetails({ visibility: 'PRIVATE' });
      await pass(0);
      last(saving.patches).resolve({ kind: 'conflict' });
      expect(await chosen).toBeNull();
      expect(saving.store.getState()).toMatchObject({ saveStatus: 'conflict', version: '"v1"', visibilityUnknown: true });
    });

    it('al volver a mirar se relee, sin pisar lo escrito', async () => {
      const saving = savingStore();
      const { store } = saving;
      unreadable(saving);
      await lose(saving);
      entered(saving);
      const reading = store.getState().checkVisibility();
      // A medias: no se puede enviar y aquí tiene que seguir.
      rename(store, 'c', '');
      await reading;
      expect(store.getState()).toMatchObject({ visibilityUnknown: false, version: '"v2"', tripStatus: 'idle', dirty: true });
      expect(order(store)).toEqual([['a', 'b'], ['c', 'd']]);
      expect(store.getState().draft.chapters[1]?.stops[0]?.name).toBe('');
    });
  });
});

describe('propuestas y guardado', () => {
  const PROPOSAL = { id: 'p1', position: 0, lat: 64, lng: -20, photoIds: ['f1'], status: 'PENDING' as const };
  const BATCH = { id: 'b1', createdAt: '2027-01-01T00:00:00Z', status: 'READY' as const, photosNoise: 0, photosWithoutGps: 0, proposals: [PROPOSAL] };

  function proposalsApi(accept: ProposalsApi['accept']): ProposalsApi {
    return { load: () => Promise.resolve({ kind: 'loaded', batch: BATCH }), request: vi.fn(), accept, discard: vi.fn() };
  }

  it('aceptar guarda antes lo pendiente y conserva lo que sigue a medias', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    const versions: string[] = [];
    const api = proposalsApi((_id, version) => {
      versions.push(version);
      const document = savedFrom(last(puts).body);
      document.chapters[1]?.stops.push(stop('nueva'));
      return Promise.resolve({ kind: 'accepted', document, version: '"v3"', stopId: 'nueva' });
    });
    await store.getState().openProposals(api);
    rename(store, 'c', 'Vik');
    store.getState().addStopOnMap('Mirador');
    const accepting = store.getState().acceptProposal(api, 'p1');
    await pass(0);
    expect(store.getState().proposals.busyId).toBe('p1');
    expect(versions).toEqual([]);
    await accept(saving);
    await accepting;
    expect(versions).toEqual(['"v2"']);
    expect(store.getState()).toMatchObject({ version: '"v3"', selectedStopId: 'nueva', proposals: { busyId: null } });
    const names = store.getState().draft.chapters.flatMap((c) => c.stops.map((s) => s.name));
    expect(names).toContain('Mirador');
    expect(names).toContain('NUEVA');
    // Lo guardado ya incluye la parada aceptada: no hay nada más que enviar.
    await pass(60_000);
    expect(puts).toHaveLength(1);
  });

  it('si no se ha podido guardar, no acepta y lo dice en la propuesta', async () => {
    const { store, puts } = savingStore();
    const accepted = vi.fn();
    const api = proposalsApi(accepted);
    await store.getState().openProposals(api);
    rename(store, 'c', 'Vik');
    const accepting = store.getState().acceptProposal(api, 'p1');
    await pass(0);
    last(puts).resolve({ kind: 'failed', message: 'x', retry: { afterMs: null } });
    await accepting;
    expect(accepted).not.toHaveBeenCalled();
    expect(store.getState().proposals).toMatchObject({ busyId: null, errors: { p1: { general: [expect.stringContaining('guardar')] } } });
  });
});

describe('distancias', () => {
  const leg = { distanceM: 1000, durationS: 60 };
  const ALL = { b: leg, c: leg, d: leg };

  it('tras cambiar la ruta se vuelven a leer hasta tenerlas todas', async () => {
    const saving = savingStore(DOC, ALL);
    const { store, current } = saving;
    store.getState().updateStop('d', { coords: [-18, 63] });
    await pass(IDLE_MS);
    await accept(saving);
    current.legs = { b: leg, c: leg };
    await pass(LEGS_DELAYS[0]);
    expect(current.legsReads).toBe(1);
    expect(currentLegs(store.getState())['d']).toBeUndefined();
    current.legs = { ...ALL, d: { distanceM: 5000, durationS: 60 } };
    await pass(LEGS_DELAYS[1]);
    expect(currentLegs(store.getState())['d']?.distanceM).toBe(5000);
    await pass(600_000);
    expect(current.legsReads).toBe(2);
  });

  it('se rinde tras unos intentos y para al salir', async () => {
    const saving = savingStore(DOC, ALL);
    saving.store.getState().updateStop('d', { coords: [-18, 63] });
    await pass(IDLE_MS);
    await accept(saving);
    await pass(600_000);
    expect(saving.current.legsReads).toBe(LEGS_DELAYS.length);

    const leaving = savingStore(DOC, ALL);
    leaving.store.getState().updateStop('d', { coords: [-18, 63] });
    await pass(IDLE_MS);
    await accept(leaving);
    leaving.store.getState().connect()();
    await pass(600_000);
    expect(leaving.current.legsReads).toBe(0);
  });

  it('no pregunta si la ruta no ha cambiado ni por tramos que no van por carretera', async () => {
    const saving = savingStore(DOC, ALL);
    rename(saving.store, 'd', 'Hella');
    await pass(IDLE_MS);
    await accept(saving);
    saving.store.getState().updateStop('d', { arrivalMode: 'boat' });
    await pass(IDLE_MS);
    await accept(saving, '"v3"');
    await pass(600_000);
    expect(saving.current.legsReads).toBe(0);
  });
});

describe('sin saber si ha entrado', () => {
  const lost = () => new TypeError('Failed to fetch');
  const names = (body: ReturnType<typeof savingStore>['puts'][number]['body']) => body.chapters[1]?.stops.map((s) => s.name);

  /** La red se corta sin respuesta después de enviar `Vik`, y aquí se deshace. */
  async function cutAndUndo(saving: Saving) {
    rename(saving.store, 'c', 'Vik');
    await pass(IDLE_MS);
    last(saving.puts).reject(lost());
    await pass(0);
    rename(saving.store, 'c', 'C');
  }

  /** El servidor tiene esto desde que el envío llegó, con la versión nueva. */
  const landed = ({ current, puts }: Saving, document = savedFrom(last(puts).body)) => {
    current.route = { kind: 'loaded', document, version: '"v2"' };
    current.trip = { kind: 'loaded', trip: TRIP, version: '"v2"' };
  };

  it('deshacer lo enviado no es «Guardado»: se reenvía', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    await cutAndUndo(saving);
    expect(saveState(store.getState())).toBe('failed');
    expect(hasUnsaved(store.getState())).toBe(true);
    await pass(2000);
    expect(puts).toHaveLength(2);
    expect(names(last(puts).body)).toEqual(['C', 'D']);
    await accept(saving);
    expect(saveState(store.getState())).toBe('saved');
    expect(hasUnsaved(store.getState())).toBe(false);
  });

  it('el 412 de un envío que sí había entrado se adopta sin molestar', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    await cutAndUndo(saving);
    landed(saving);
    await pass(2000);
    last(puts).resolve({ kind: 'conflict' });
    await pass(0);
    expect(saveState(store.getState())).not.toBe('conflict');
    await pass(IDLE_MS);
    expect(puts).toHaveLength(3);
    expect(last(puts)).toMatchObject({ version: '"v2"' });
    expect(names(last(puts).body)).toEqual(['C', 'D']);
    await accept(saving, '"v3"');
    expect(saveState(store.getState())).toBe('saved');
    expect(store.getState()).toMatchObject({ version: '"v3"', dirty: false, unconfirmed: false });
  });

  it('si en el servidor hay otra cosa, el 412 es un conflicto', async () => {
    const saving = savingStore();
    const { store, puts } = saving;
    await cutAndUndo(saving);
    landed(saving, DOC);
    await pass(2000);
    last(puts).resolve({ kind: 'conflict' });
    await pass(0);
    expect(saveState(store.getState())).toBe('conflict');
  });

  it('el título que sí entró se adopta, y el deshecho se vuelve a enviar', async () => {
    const saving = savingStore();
    const { store, patches, current } = saving;
    store.getState().setTripValue('title', 'Fiordos');
    await pass(IDLE_MS);
    last(patches).reject(lost());
    await pass(0);
    store.getState().setTripValue('title', TRIP.title);
    current.trip = { kind: 'loaded', trip: { ...TRIP, title: 'Fiordos' }, version: '"v2"' };
    await pass(2000);
    expect(last(patches).body).toEqual({ title: TRIP.title });
    last(patches).resolve({ kind: 'conflict' });
    await pass(0);
    expect(saveState(store.getState())).not.toBe('conflict');
    await pass(IDLE_MS);
    expect(last(patches)).toMatchObject({ version: '"v2"', body: { title: TRIP.title } });
  });
});
