import { describe, expect, it } from 'vitest';
import type { ItineraryDocument } from '@/lib/editor';
import { errorCountLabel, loadResult, putResult, saveLabel } from '@/lib/itinerarySave';

const DOC: ItineraryDocument = { chapters: [] };

describe('putResult', () => {
  it('un 200 con ETag es el documento guardado con su versión', () => {
    expect(putResult({ status: 200, data: DOC, error: undefined, etag: '"7"' })).toEqual({ kind: 'saved', document: DOC, version: '"7"' });
  });

  it('un 412 es un conflicto', () => {
    expect(putResult({ status: 412, data: undefined, error: { title: 'Precondition Failed' }, etag: null })).toEqual({ kind: 'conflict' });
  });

  it('un 422 trae los errores con su puntero completo', () => {
    const result = putResult({
      status: 422,
      data: undefined,
      error: {
        title: 'Itinerario no válido',
        detail: 'El itinerario no cumple las reglas del servidor.',
        errors: [{ pointer: '/chapters/0/stops/1/slug', code: 'duplicate-slug', message: 'Slug repetido.' }],
      },
      etag: null,
    });
    expect(result).toEqual({
      kind: 'invalid',
      errors: [{ pointer: '/chapters/0/stops/1/slug', message: 'Slug repetido.' }],
      message: 'El itinerario no cumple las reglas del servidor.',
    });
  });

  it('el 428, el 500 y los demás son un error general', () => {
    expect(putResult({ status: 428, data: undefined, error: { title: 'Falta If-Match' }, etag: null })).toEqual({ kind: 'failed', message: 'Falta If-Match' });
    expect(putResult({ status: 500, data: undefined, error: { title: 'Internal Server Error' }, etag: null })).toMatchObject({
      kind: 'failed',
      message: expect.stringContaining('No se ha podido guardar') as string,
    });
    expect(putResult({ status: 403, data: undefined, error: undefined, etag: null })).toMatchObject({ kind: 'failed' });
    // Sin ETag no hay versión con la que seguir: mejor un error que un 412 seguro en el siguiente guardado.
    expect(putResult({ status: 200, data: DOC, error: undefined, etag: null })).toMatchObject({ kind: 'failed' });
  });
});

describe('loadResult', () => {
  it('necesita el documento y el ETag', () => {
    expect(loadResult({ status: 200, data: DOC, error: undefined, etag: '"3"' })).toEqual({ kind: 'loaded', document: DOC, version: '"3"' });
    expect(loadResult({ status: 404, data: undefined, error: {}, etag: null })).toMatchObject({ kind: 'failed' });
  });
});

describe('saveLabel', () => {
  it('lo que está pasando manda sobre los cambios pendientes', () => {
    expect(saveLabel('saving', true)).toBe('Guardando…');
    expect(saveLabel('reloading', true)).toBe('Recargando…');
    expect(saveLabel('failed', true)).toBe('Cambios sin guardar');
    expect(saveLabel('saved', true)).toBe('Cambios sin guardar');
    expect(saveLabel('saved', false)).toBe('Guardado');
    expect(saveLabel('idle', false)).toBeNull();
  });
});

describe('errorCountLabel', () => {
  it('singular y plural', () => {
    expect(errorCountLabel(1)).toBe('1 error');
    expect(errorCountLabel(3)).toBe('3 errores');
  });
});
