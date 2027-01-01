import type { components } from '@/api/schema';
import { isEmailNotVerified } from '@/lib/emailVerification';
import { DEFAULT_TRIP_TITLE } from '@/lib/newTrip';
import { parseProblem, problemMessage, problemType } from '@/lib/problem';
import type { TripVisibility } from '@/lib/tripList';

export type TripDetails = components['schemas']['TripDetails'];
export type TripPatch = components['schemas']['TripPatch'];

export type TripMeta = Pick<TripDetails, 'title' | 'description' | 'visibility' | 'startDate'>;

/** Los campos del formulario del viaje; los opcionales vacíos son cadena vacía, no `null`. */
export interface TripFormValues {
  title: string;
  description: string;
  visibility: TripVisibility;
  startDate: string;
}

const TRIP_WITHDRAWN = 'urn:tripmap:problem:trip-withdrawn';
/** Por qué no se puede compartir un viaje con `withdrawnAt`. */
export const WITHDRAWN_MESSAGE = 'Un administrador ha retirado este viaje y no se puede publicar. Puedes seguir editándolo.';

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 2000;

export function formValues(trip: TripMeta): TripFormValues {
  return {
    // El título por defecto es no tener ninguno: el campo sale vacío.
    title: trip.title === DEFAULT_TRIP_TITLE ? '' : trip.title,
    description: trip.description ?? '',
    visibility: trip.visibility,
    startDate: trip.startDate ?? '',
  };
}

/**
 * El JSON Merge Patch con solo lo que ha cambiado respecto a `base`. Un campo
 * opcional vaciado va como `null`, que es como el servidor lo borra.
 */
export function buildPatch(base: TripMeta, values: TripFormValues): TripPatch {
  const patch: TripPatch = {};
  const title = values.title.trim();
  const description = values.description.trim() === '' ? null : values.description.trim();
  const startDate = values.startDate === '' ? null : values.startDate;
  // Vacío sobre el título por defecto es no haber escrito nada.
  if (title !== base.title && !(title === '' && base.title === DEFAULT_TRIP_TITLE)) patch.title = title;
  if (description !== base.description) patch.description = description;
  if (values.visibility !== base.visibility) patch.visibility = values.visibility;
  if (startDate !== base.startDate) patch.startDate = startDate;
  return patch;
}

/** Errores por campo que el cliente puede ver sin preguntar al servidor. `base` es el viaje guardado. */
export function validateTripForm(values: TripFormValues, base: Pick<TripMeta, 'title'> | null = null): Record<string, string> {
  const errors: Record<string, string> = {};
  const title = values.title.trim();
  if (title === '' && base?.title !== DEFAULT_TRIP_TITLE) errors['title'] = 'El título es obligatorio.';
  else if (title.length > MAX_TITLE) errors['title'] = `Máximo ${MAX_TITLE} caracteres.`;
  if (values.description.trim().length > MAX_DESCRIPTION) errors['description'] = `Máximo ${MAX_DESCRIPTION} caracteres.`;
  return errors;
}

export type PatchFailure =
  /** 412: alguien ha guardado otra versión del viaje. */
  | { kind: 'conflict' }
  /** 400 o 422 con errores por campo (o un mensaje general si no vienen). */
  | { kind: 'invalid'; fields: Record<string, string>; message: string | null }
  /** 403 `email-not-verified`: publicar exige el email verificado. */
  | { kind: 'unverified' }
  | { kind: 'other'; message: string };

/** Interpreta la respuesta de error del PATCH. */
export function patchFailure(status: number, body: unknown): PatchFailure {
  if (status === 412) return { kind: 'conflict' };
  if (isEmailNotVerified(status, body)) return { kind: 'unverified' };
  if (status === 403 && problemType(body) === TRIP_WITHDRAWN) return { kind: 'other', message: WITHDRAWN_MESSAGE };
  const problem = parseProblem(body);
  if (status === 400 || status === 422) {
    const hasFields = Object.keys(problem.fields).length > 0;
    return { kind: 'invalid', fields: problem.fields, message: hasFields ? null : problemMessage(problem, 'Datos no válidos.') };
  }
  if (status === 403) return { kind: 'other', message: 'No tienes permiso para editar este viaje.' };
  return { kind: 'other', message: problemMessage(problem, 'No se han podido guardar los datos del viaje.') };
}
