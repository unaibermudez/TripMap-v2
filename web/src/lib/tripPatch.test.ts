import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIP_TITLE } from '@/lib/newTrip';
import { buildPatch, formValues, patchFailure, validateTripForm, WITHDRAWN_MESSAGE, type TripMeta } from '@/lib/tripPatch';

const BASE: TripMeta = {
  title: 'Islandia',
  description: 'Dos semanas',
  visibility: 'PRIVATE',
  startDate: '2026-04-12',
};

describe('buildPatch', () => {
  it('no manda nada si no hay cambios', () => {
    expect(buildPatch(BASE, formValues(BASE))).toEqual({});
  });

  it('manda solo los campos cambiados', () => {
    expect(buildPatch(BASE, { ...formValues(BASE), title: ' Islandia 2026 ', visibility: 'LINK' })).toEqual({
      title: 'Islandia 2026',
      visibility: 'LINK',
    });
  });

  it('vacía los opcionales con null', () => {
    expect(buildPatch(BASE, { ...formValues(BASE), description: '  ', startDate: '' })).toEqual({
      description: null,
      startDate: null,
    });
  });

  it('un opcional ya vacío que sigue vacío no se manda', () => {
    const base = { ...BASE, description: null, startDate: null };
    expect(buildPatch(base, formValues(base))).toEqual({});
  });
});

describe('validateTripForm', () => {
  it('pide el título', () => {
    expect(validateTripForm({ ...formValues(BASE), title: '  ' })['title']).toBeDefined();
  });
  it('acota título y descripción', () => {
    const errors = validateTripForm({ ...formValues(BASE), title: 'a'.repeat(201), description: 'b'.repeat(2001) });
    expect(Object.keys(errors).sort()).toEqual(['description', 'title']);
  });
  it('acepta un formulario válido', () => {
    expect(validateTripForm(formValues(BASE))).toEqual({});
  });
});

describe('patchFailure', () => {
  it('412 es un conflicto', () => {
    expect(patchFailure(412, null)).toEqual({ kind: 'conflict' });
  });
  it('422 con punteros da errores por campo', () => {
    const body = { errors: [{ pointer: '/title', message: 'Demasiado largo' }] };
    expect(patchFailure(422, body)).toEqual({ kind: 'invalid', fields: { title: 'Demasiado largo' }, message: null });
  });
  it('400 sin campos da el detalle general', () => {
    expect(patchFailure(400, { detail: 'Cuerpo ilegible' })).toEqual({ kind: 'invalid', fields: {}, message: 'Cuerpo ilegible' });
  });
  it('403 email-not-verified es «sin verificar», y otro 403 sigue siendo un permiso', () => {
    expect(patchFailure(403, { type: 'urn:tripmap:problem:email-not-verified' })).toEqual({ kind: 'unverified' });
    expect(patchFailure(403, { type: 'about:blank' }).kind).toBe('other');
  });
  it('403 trip-withdrawn dice que lo ha retirado un administrador', () => {
    expect(patchFailure(403, { type: 'urn:tripmap:problem:trip-withdrawn' })).toEqual({ kind: 'other', message: WITHDRAWN_MESSAGE });
  });
  it('403 y el resto dan un mensaje', () => {
    expect(patchFailure(403, null).kind).toBe('other');
    expect(patchFailure(500, null)).toEqual({ kind: 'other', message: 'No se han podido guardar los datos del viaje.' });
  });
});

describe('el título por defecto', () => {
  const untitled: TripMeta = { ...BASE, title: DEFAULT_TRIP_TITLE };

  it('se ve como un campo vacío', () => {
    expect(formValues(untitled).title).toBe('');
  });

  it('vacío no es un error ni se envía nada', () => {
    expect(validateTripForm(formValues(untitled), untitled)).toEqual({});
    expect(buildPatch(untitled, formValues(untitled))).toEqual({});
  });

  it('al escribir se envía, y con nombre ya puesto vuelve a ser obligatorio', () => {
    expect(buildPatch(untitled, { ...formValues(untitled), title: 'Japón' })).toEqual({ title: 'Japón' });
    expect(validateTripForm({ ...formValues(BASE), title: '' }, BASE).title).toBeDefined();
  });
});
