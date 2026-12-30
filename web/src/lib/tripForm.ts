import { touchedKey } from '@/lib/chapterErrors';
import { buildPatch, formValues, validateTripForm, type TripFormValues, type TripMeta, type TripPatch } from '@/lib/tripPatch';

/** El id con el que los campos del formulario de datos del viaje entran en `touched`. */
export const TRIP_TOUCH_ID = 'trip';

/**
 * Lo que el formulario de datos cambia respecto a lo guardado. La visibilidad
 * no está en el formulario (se cambia al compartir): se toma de la base para
 * que nunca viaje en este PATCH.
 */
export function tripFormPatch(base: TripMeta, values: TripFormValues): TripPatch {
  return buildPatch(base, { ...values, visibility: base.visibility });
}

export function isTripDirty(base: TripMeta | null, values: TripFormValues): boolean {
  return base !== null && Object.keys(tripFormPatch(base, values)).length > 0;
}

/** Lo que se puede enviar del formulario: un campo no válido se queda con su valor guardado, así que no viaja. */
export function sendableTripPatch(base: TripMeta, values: TripFormValues, serverFields: Readonly<Record<string, string>>): TripPatch {
  const invalid = { ...validateTripForm(values, base), ...serverFields };
  return Object.fromEntries(Object.entries(tripFormPatch(base, values)).filter(([field]) => !(field in invalid)));
}

/** Lo escrito, sobre otra versión del viaje: se conserva lo que se había cambiado y el resto pasa a lo que hay ahora. */
export function rebaseTripValues(before: TripMeta, values: TripFormValues, now: TripMeta, keep: TripPatch = {}): TripFormValues {
  const changed = { ...keep, ...tripFormPatch(before, values) };
  return { ...formValues(now), ...Object.fromEntries(Object.entries(values).filter(([field]) => field in changed)) };
}

/** Los errores del formulario que se enseñan: los de campos tocados o, tras pedir verlos, todos; y siempre los del servidor. */
export function visibleTripErrors(
  values: TripFormValues,
  touched: Readonly<Record<string, true>>,
  reveal: boolean,
  serverFields: Readonly<Record<string, string>>,
  base: Pick<TripMeta, 'title'> | null = null,
): Record<string, string> {
  const client = validateTripForm(values, base);
  const shown = Object.fromEntries(
    Object.entries(client).filter(([field]) => reveal || touched[touchedKey(TRIP_TOUCH_ID, field)] !== undefined),
  );
  return { ...shown, ...serverFields };
}
