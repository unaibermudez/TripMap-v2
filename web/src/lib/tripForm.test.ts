import { describe, expect, it } from 'vitest';
import { touchedKey } from '@/lib/chapterErrors';
import {
  isTripDirty,
  rebaseTripValues,
  sendableTripPatch,
  tripFormPatch,
  TRIP_TOUCH_ID,
  visibleTripErrors,
} from '@/lib/tripForm';
import { formValues, type TripMeta } from '@/lib/tripPatch';

const BASE: TripMeta = { title: 'Islandia', description: null, visibility: 'PRIVATE', startDate: null };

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

describe('sendableTripPatch', () => {
  it('un campo no válido o rechazado por el servidor no viaja; el resto, sí', () => {
    const values = { ...formValues(BASE), title: ' ', description: 'Dos semanas', startDate: '2026-05-01' };
    expect(sendableTripPatch(BASE, values, { startDate: 'mal' })).toEqual({ description: 'Dos semanas' });
  });
});

describe('rebaseTripValues', () => {
  it('conserva lo que se ha cambiado aquí y toma el resto de la versión nueva', () => {
    const now: TripMeta = { ...BASE, title: 'De la otra', description: 'También' };
    expect(rebaseTripValues(BASE, { ...formValues(BASE), title: 'Mío' }, now)).toMatchObject({ title: 'Mío', description: 'También' });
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
