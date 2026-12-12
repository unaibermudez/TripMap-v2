export const MIN_QUERY_LENGTH = 2;
export const DEBOUNCE_MS = 400;
export const RESULT_LIMIT = 6;

/** Texto listo para buscar, o `null` si todavía es demasiado corto. */
export function searchableQuery(text: string): string | null {
  const query = text.trim();
  return query.length >= MIN_QUERY_LENGTH ? query : null;
}

/** El mensaje para el usuario según el estado HTTP de una búsqueda fallida. */
export function searchErrorMessage(status: number | null): string {
  if (status === 429) return 'Demasiadas búsquedas; espera un momento';
  if (status === 503 || status === null) return 'El buscador no responde; coloca la parada con un clic en el mapa';
  return 'No se ha podido buscar; prueba de nuevo';
}

export type ListKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/** Opción activa tras una flecha; `-1` es «ninguna». Da la vuelta en los extremos. */
export function nextActiveIndex(current: number, key: ListKey, length: number): number {
  if (length === 0) return -1;
  switch (key) {
    case 'ArrowDown':
      return current >= length - 1 ? 0 : current + 1;
    case 'ArrowUp':
      return current <= 0 ? length - 1 : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
  }
}

/** El código de país de una parada son dos letras mayúsculas; cualquier otra cosa no se copia. */
export function countryCodeOf(country: string | null | undefined): string | null {
  const code = country?.trim().toUpperCase();
  return code !== undefined && /^[A-Z]{2}$/.test(code) ? code : null;
}
