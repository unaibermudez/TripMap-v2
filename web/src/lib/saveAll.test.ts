import { describe, expect, it } from 'vitest';
import { touchedKey } from '@/lib/chapterErrors';
import {
  isTripDirty,
  itineraryVersionAfterPatch,
  partialFailureMessage,
  planSave,
  tripFormPatch,
  TRIP_TOUCH_ID,
  visibleTripErrors,
} from '@/lib/saveAll';
import { formValues, type TripMeta } from '@/lib/tripPatch';

const BASE: TripMeta = { title: 'Islandia', description: null, kind: 'JOURNEY', visibility: 'PRIVATE', startDate: null };
const NO_ERRORS = {};

describe('tripFormPatch', () => {
  it('solo lleva lo cambiado y nunca la visibilidad', () => {
    const values = { ...formValues(BASE), title: ' Nuevo ', visibility: 'PUBLIC' as const };
    expect(tripFormPatch(BASE, values)).toEqual({ title: 'Nuevo' });
  });

  it('con la base cambiada por «Compartir» no devuelve la visibilidad vieja', () => {
    const shared: TripMeta = { ...BASE, visibility: 'LINK' };
    expect(tripFormPatch(shared, formValues(BASE))).toEqual({});
  });
});

describe('isTripDirty', () => {
  it('es falso sin base o sin diferencias', () => {
    expect(isTripDirty(null, formValues(BASE))).toBe(false);
    expect(isTripDirty(BASE, formValues(BASE))).toBe(false);
    expect(isTripDirty(BASE, { ...formValues(BASE), description: 'x' })).toBe(true);
  });
});

describe('planSave', () => {
  const clean = { tripPatch: {}, tripErrors: NO_ERRORS, itineraryDirty: false, itineraryErrorCount: 0 };

  it('sin cambios no hace nada', () => {
    expect(planSave(clean)).toEqual({ kind: 'nothing' });
  });

  it('solo datos: solo el PATCH', () => {
    expect(planSave({ ...clean, tripPatch: { title: 'N' } })).toEqual({ kind: 'run', steps: ['trip'] });
  });

  it('solo itinerario: solo el PUT', () => {
    expect(planSave({ ...clean, itineraryDirty: true })).toEqual({ kind: 'run', steps: ['itinerary'] });
  });

  it('con los dos, primero los datos y luego el itinerario', () => {
    expect(planSave({ ...clean, tripPatch: { title: 'N' }, itineraryDirty: true })).toEqual({ kind: 'run', steps: ['trip', 'itinerary'] });
  });

  it('un error en una parte cambiada impide guardar las dos', () => {
    const both = { ...clean, tripPatch: { title: '' }, itineraryDirty: true };
    expect(planSave({ ...both, tripErrors: { title: 'x' } })).toEqual({ kind: 'invalid', trip: true, itinerary: false });
    expect(planSave({ ...both, itineraryErrorCount: 2 })).toEqual({ kind: 'invalid', trip: false, itinerary: true });
  });

  it('los errores de una parte sin cambios no cuentan', () => {
    expect(planSave({ ...clean, itineraryDirty: true, tripErrors: { title: 'x' } })).toEqual({ kind: 'run', steps: ['itinerary'] });
  });
});

describe('visibleTripErrors', () => {
  const empty = { ...formValues(BASE), title: '' };

  it('no enseña errores sin tocar el campo ni intentar guardar', () => {
    expect(visibleTripErrors(empty, {}, false, {})).toEqual({});
  });

  it('enseña el del campo tocado', () => {
    expect(Object.keys(visibleTripErrors(empty, { [touchedKey(TRIP_TOUCH_ID, 'title')]: true }, false, {}))).toEqual(['title']);
  });

  it('tras intentar guardar enseña todos, y siempre los del servidor', () => {
    expect(Object.keys(visibleTripErrors(empty, {}, true, {}))).toEqual(['title']);
    expect(visibleTripErrors(formValues(BASE), {}, false, { startDate: 'mal' })).toEqual({ startDate: 'mal' });
  });
});

describe('itineraryVersionAfterPatch', () => {
  it('usa la versión que devolvió el PATCH', () => {
    expect(itineraryVersionAfterPatch('"v2"', '"v1"', false)).toBe('"v2"');
  });

  it('tras un reintento por 412 mantiene la anterior para que el PUT avise', () => {
    expect(itineraryVersionAfterPatch('"v9"', '"v1"', true)).toBe('"v1"');
  });
});

describe('partialFailureMessage', () => {
  it('dice qué se guardó y qué no', () => {
    expect(partialFailureMessage('Sin red.')).toBe('Los datos del viaje se han guardado, pero el itinerario no. Sin red.');
    expect(partialFailureMessage(null)).toBe('Los datos del viaje se han guardado, pero el itinerario no.');
  });
});
