import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDLE_MS } from '@/lib/autosave';
import { DOC, last, savedFrom, savingStore, TRIP } from '@/lib/editorStore.fixtures';
import { RESTORE_CHANGED, RESTORE_GONE, RESTORE_UNKNOWN, RESTORE_UNLOADED, RESTORE_UNSAVED } from '@/lib/tripBackup';

const AT = '2026-12-29T18:05:00Z';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Un editor con copia, con la confirmación abierta. En el servidor, otra versión del viaje. */
async function asking() {
  const saving = savingStore();
  saving.current.backup = AT;
  saving.current.route = { kind: 'loaded', document: { chapters: DOC.chapters.slice(0, 1) }, version: '"v3"' };
  saving.current.trip = { kind: 'loaded', trip: { ...TRIP, title: 'Antes' }, version: '"v3"' };
  const disconnect = saving.store.getState().connect();
  await pass(0);
  saving.store.getState().openRestore();
  return { ...saving, disconnect };
}

describe('restaurar la versión anterior', () => {
  it('sin copia no hay nada que ofrecer', async () => {
    const { store } = savingStore();
    store.getState().connect();
    await pass(0);
    store.getState().openRestore();
    expect(store.getState()).toMatchObject({ backupSavedAt: null, restore: null });
  });

  it('una sola petición, y lo que se ve pasa a ser lo restaurado', async () => {
    const { store, restores, puts } = await asking();
    void store.getState().confirmRestore();
    void store.getState().confirmRestore();
    await pass(0);
    expect(restores).toHaveLength(1);
    expect(last(restores).version).toBe('"v1"');
    last(restores).resolve({ kind: 'restored', omittedPhotos: 2 });
    await pass(0);
    expect(store.getState()).toMatchObject({ version: '"v3"', dirty: false, backupSavedAt: AT, tripValues: { title: 'Antes' }, restore: { phase: 'done', omittedPhotos: 2 } });
    expect(store.getState().draft.chapters).toHaveLength(1);
    await pass(60_000);
    expect(puts).toHaveLength(0);
  });

  it('guarda primero lo que falte, y restaura sobre esa versión', async () => {
    const { store, puts, restores } = await asking();
    store.getState().updateStop('c', { name: 'Vik' });
    void store.getState().confirmRestore();
    await pass(0);
    expect(restores).toHaveLength(0);
    last(puts).resolve({ kind: 'saved', document: savedFrom(last(puts).body), version: '"v2"' });
    await pass(0);
    expect(last(restores).version).toBe('"v2"');
  });

  it('si no se puede guardar, no restaura ni pierde el cambio', async () => {
    const { store, restores } = await asking();
    store.getState().updateStop('c', { name: '' });
    await store.getState().confirmRestore();
    expect(restores).toHaveLength(0);
    expect(store.getState()).toMatchObject({ dirty: true, restore: { phase: 'failed', message: RESTORE_UNSAVED } });
  });

  it('con un 412 queda en el conflicto de siempre', async () => {
    const { store, restores } = await asking();
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).resolve({ kind: 'conflict' });
    await pass(0);
    expect(store.getState()).toMatchObject({ restore: null, saveStatus: 'conflict', saveMessage: 'No se ha restaurado nada.', version: '"v1"' });
  });

  it('sin respuesta no afirma nada, y un 412 al reintentar enseña la versión guardada', async () => {
    const { store, restores } = await asking();
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).reject(new Error('red'));
    await pass(0);
    expect(store.getState().restore).toMatchObject({ phase: 'failed', message: RESTORE_UNKNOWN });
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).resolve({ kind: 'conflict' });
    await pass(0);
    expect(store.getState()).toMatchObject({ saveStatus: 'idle', version: '"v3"', restore: { phase: 'stopped', message: RESTORE_CHANGED } });
  });

  it('al cancelar tras quedarse sin respuesta, comprueba qué hay en el servidor', async () => {
    const { store, restores } = await asking();
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).reject(new Error('red'));
    await pass(0);
    await store.getState().closeRestore();
    expect(store.getState()).toMatchObject({ restore: null, version: '"v3"' });
  });

  it('si la copia ha caducado, la opción desaparece', async () => {
    const { store, restores } = await asking();
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).resolve({ kind: 'gone' });
    await pass(0);
    expect(store.getState()).toMatchObject({ backupSavedAt: null, restore: { phase: 'stopped', message: RESTORE_GONE } });
  });

  it('restaurado pero sin poder leerlo: se reintenta solo la lectura, y no se puede cerrar', async () => {
    const { store, restores, current, puts } = await asking();
    const route = current.route;
    current.route = { kind: 'failed', message: 'sin red' };
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).resolve({ kind: 'restored', omittedPhotos: 0 });
    await pass(0);
    await store.getState().closeRestore();
    expect(store.getState()).toMatchObject({ version: '"v1"', restore: { phase: 'unloaded', message: RESTORE_UNLOADED } });
    current.route = route;
    await store.getState().confirmRestore();
    expect(restores).toHaveLength(1);
    expect(store.getState()).toMatchObject({ version: '"v3"', restore: { phase: 'done' } });
    await pass(IDLE_MS * 2);
    expect(puts).toHaveLength(0);
  });

  it('con una foto subiéndose no restaura hasta que termina', async () => {
    const { store, restores } = await asking();
    const finished = store.getState().startUpload();
    await store.getState().confirmRestore();
    expect(restores).toHaveLength(0);
    expect(store.getState().restore?.phase).toBe('confirm');
    finished();
    void store.getState().confirmRestore();
    await pass(0);
    expect(restores).toHaveLength(1);
  });

  it('lo que entra en el borrador durante la petición no se descarta sin preguntar', async () => {
    const { store, restores } = await asking();
    void store.getState().confirmRestore();
    await pass(0);
    store.getState().updateStop('c', { name: 'Vik' });
    last(restores).resolve({ kind: 'restored', omittedPhotos: 0 });
    await pass(0);
    expect(store.getState()).toMatchObject({ restore: null, saveStatus: 'conflict', version: '"v1"', dirty: true });
    expect(store.getState().draft.chapters.flatMap((chapter) => chapter.stops).map((s) => s.name)).toContain('Vik');
  });

  it('sin respuesta ni relectura, el conflicto posterior puede venir de la restauración', async () => {
    const { store, restores, current, puts } = await asking();
    current.route = { kind: 'failed', message: 'sin red' };
    void store.getState().confirmRestore();
    await pass(0);
    last(restores).reject(new Error('red'));
    await pass(0);
    await store.getState().closeRestore();
    store.getState().updateStop('c', { name: 'Vik' });
    await pass(IDLE_MS);
    last(puts).resolve({ kind: 'conflict' });
    await pass(0);
    expect(store.getState()).toMatchObject({ saveStatus: 'conflict', unsureRestoreVersion: '"v1"', version: '"v1"' });
    // Y al volver a restaurar tampoco se afirma que no se hizo.
    store.getState().openRestore();
    expect(store.getState().restore?.maybeRestored).toBe(true);
  });
});
