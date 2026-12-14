/**
 * Pistas de uso que se enseñan una sola vez y se recuerdan en el navegador:
 * nunca un tutorial. `swipe` es la de la hoja de móvil y `keys`, la de las
 * flechas en escritorio.
 */
export type HintId = 'swipe' | 'keys';

export const HINTS_STORAGE_KEY = 'tripmap:hints-seen';

const HINT_IDS: readonly HintId[] = ['swipe', 'keys'];

const isHintId = (value: unknown): value is HintId =>
  typeof value === 'string' && (HINT_IDS as readonly string[]).includes(value);

/** Lo guardado, tolerante: un valor roto o de otra versión cuenta como nada visto. */
export function parseSeenHints(raw: string | null): HintId[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? [...new Set(value.filter(isHintId))] : [];
  } catch {
    return [];
  }
}

export function serializeSeenHints(seen: readonly HintId[]): string {
  return JSON.stringify([...new Set(seen)]);
}
