import { isIsoDate } from '@/lib/duplicate';

/*
 * «Copiar y editar» viaja en la URL (`?copiar=<slug>&desde=<fecha>`): así sobrevive al paso por el
 * login y se puede guardar o compartir como enlace.
 */

const SLUG_PARAM = 'copiar';
const DATE_PARAM = 'desde';

export interface CopyIntent {
  slug: string;
  /** `AAAA-MM-DD`, o vacía. */
  startDate: string;
}

export function readCopyIntent(search: string): CopyIntent | null {
  const params = new URLSearchParams(search);
  const slug = params.get(SLUG_PARAM);
  if (slug === null || slug === '') return null;
  const date = params.get(DATE_PARAM) ?? '';
  return { slug, startDate: isIsoDate(date) ? date : '' };
}

/** La misma query con la intención puesta o, con `null`, quitada; el resto se conserva. */
export function withCopyIntent(search: string, intent: CopyIntent | null): string {
  const params = new URLSearchParams(search);
  params.delete(SLUG_PARAM);
  params.delete(DATE_PARAM);
  if (intent !== null) {
    params.set(SLUG_PARAM, intent.slug);
    if (isIsoDate(intent.startDate)) params.set(DATE_PARAM, intent.startDate);
  }
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

const NEXT_KEY = 'tripmap_next';

/** El destino de la vuelta de Google, que sale de la aplicación y no puede llevarlo en la URL. */
export function rememberNext(next: string): void {
  try {
    sessionStorage.setItem(NEXT_KEY, next);
  } catch {
    // Sin almacenamiento se vuelve a Mis viajes.
  }
}

export function recallNext(): string | null {
  try {
    return sessionStorage.getItem(NEXT_KEY);
  } catch {
    return null;
  }
}

export function forgetNext(): void {
  try {
    sessionStorage.removeItem(NEXT_KEY);
  } catch {
    // Nada que olvidar.
  }
}
