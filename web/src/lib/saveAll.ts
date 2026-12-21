import { touchedKey } from '@/lib/chapterErrors';
import { buildPatch, validateTripForm, type TripFormValues, type TripMeta, type TripPatch } from '@/lib/tripPatch';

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

/** Los pasos de un guardado, en el orden en que se ejecutan: primero los datos, luego el itinerario. */
export type SaveStep = 'trip' | 'itinerary';

export type SavePlan =
  | { kind: 'nothing' }
  /** Hay errores de validación: no se guarda nada y se enseñan todos. */
  | { kind: 'invalid'; trip: boolean; itinerary: boolean }
  | { kind: 'run'; steps: SaveStep[] };

export interface SaveInputs {
  tripPatch: TripPatch;
  tripErrors: Readonly<Record<string, string>>;
  itineraryDirty: boolean;
  itineraryErrorCount: number;
}

/**
 * Decide qué guardar. Solo se guarda lo que ha cambiado; un error en una de
 * las partes impide guardar las dos (un solo «Guardar» no puede dejar a medias
 * lo que el usuario ve como una acción).
 */
export function planSave({ tripPatch, tripErrors, itineraryDirty, itineraryErrorCount }: SaveInputs): SavePlan {
  const tripDirty = Object.keys(tripPatch).length > 0;
  if (!tripDirty && !itineraryDirty) return { kind: 'nothing' };
  const trip = tripDirty && Object.keys(tripErrors).length > 0;
  const itinerary = itineraryDirty && itineraryErrorCount > 0;
  if (trip || itinerary) return { kind: 'invalid', trip, itinerary };
  const steps: SaveStep[] = [];
  if (tripDirty) steps.push('trip');
  if (itineraryDirty) steps.push('itinerary');
  return { kind: 'run', steps };
}

/** Los errores del formulario que se enseñan: los de campos tocados o, tras intentar guardar, todos; y siempre los del servidor. */
export function visibleTripErrors(
  values: TripFormValues,
  touched: Readonly<Record<string, true>>,
  reveal: boolean,
  serverFields: Readonly<Record<string, string>>,
): Record<string, string> {
  const client = validateTripForm(values);
  const shown = Object.fromEntries(
    Object.entries(client).filter(([field]) => reveal || touched[touchedKey(TRIP_TOUCH_ID, field)] !== undefined),
  );
  return { ...shown, ...serverFields };
}

/**
 * La versión del itinerario tras un PATCH que ha ido bien. Tras un 412 del PATCH, la versión
 * que lo aceptó incluye lo que guardó otra persona, que puede haber tocado el itinerario: no se
 * adopta, así el siguiente PUT da 412 y el usuario decide. Sin 412 previo, la versión nueva es solo nuestra.
 */
export function itineraryVersionAfterPatch(current: string, patched: string, patchWasRetry: boolean): string {
  return patchWasRetry ? current : patched;
}

/** El mensaje cuando el itinerario falla tras guardar los datos: dice qué quedó guardado y qué no. */
export function partialFailureMessage(itineraryMessage: string | null): string {
  const base = 'Los datos del viaje se han guardado, pero el itinerario no.';
  return itineraryMessage === null ? base : `${base} ${itineraryMessage}`;
}
