import { readCopyIntent } from '@/lib/intent';
import { parseProblem, problemCodes, problemType } from '@/lib/problem';

export const USERNAME_HINT = 'Letras minúsculas, números y guiones. Entre 3 y 20.';
export const MAX_HIGHLIGHTS = 2;

/** `null` es «sin elegir»; si `/me` no responde no hay usuario y no se pide nada. */
export function needsProfile(user: { username: string | null } | null): boolean {
  return user !== null && user.username === null;
}

/** Ver lo público, entrar y leer los textos legales no exige tener nombre de usuario. */
const OPEN_PATHS = /^\/($|t\/|s\/|u\/|(mi-cuenta|login|registro|auth\/callback|verificar-email|recuperar-contrasena|restablecer|privacidad|condiciones|creditos)\/?$)/;

/** Si esta dirección pide antes el perfil. Copiar un itinerario lo pide aunque la página sea pública. */
export function requiresProfile(pathname: string, search: string): boolean {
  return !OPEN_PATHS.test(pathname) || readCopyIntent(search) !== null;
}

const UNAVAILABLE = 'urn:tripmap:problem:username-';
const USERNAME_UNAVAILABLE: Record<string, string> = {
  taken: 'Ese usuario ya está cogido. Prueba con otro.',
  reserved: 'Ese usuario está reservado. Prueba con otro.',
  limit: 'Has llegado al máximo de cambios de usuario. Puedes volver a uno que ya hayas usado.',
};

const FIELD_MESSAGES: Record<string, Record<string, string>> = {
  username: {
    pattern: 'Usa de 3 a 20 letras minúsculas, números y guiones, sin guion al principio, al final ni dos seguidos.',
    'not-null': 'Elige un usuario.',
  },
  displayName: {
    size: 'El nombre no puede pasar de 50 caracteres.',
    'visible-text': 'Escribe un nombre con algún carácter visible.',
    'not-null': 'Escribe tu nombre.',
  },
};

/**
 * Los errores por campo de un registro o de un cambio de perfil. Los de nombre y usuario se distinguen
 * por el `type` y el `code`, nunca por el texto del servidor; el resto llega tal cual.
 */
export function profileFieldErrors(body: unknown): Record<string, string> {
  const fields = parseProblem(body).fields;
  const seen = new Set<string>();
  for (const { pointer, code } of problemCodes(body)) {
    const field = pointer.slice(1);
    if (seen.has(field)) continue;
    seen.add(field);
    const message = FIELD_MESSAGES[field]?.[code];
    if (message !== undefined) fields[field] = message;
  }
  const type = problemType(body);
  if (type?.startsWith(UNAVAILABLE) === true) {
    const message = USERNAME_UNAVAILABLE[type.slice(UNAVAILABLE.length)];
    if (message !== undefined) fields['username'] = message;
  }
  return fields;
}

export type SaveOutcome = 'saved' | 'failed' | 'unchanged';

/** Qué decir tras «Guardar»: son dos peticiones y una puede fallar sin la otra. */
export function saveSummary(profile: SaveOutcome, highlights: SaveOutcome): { ok: boolean; message: string } {
  if (profile === 'failed') {
    return {
      ok: false,
      message: highlights === 'saved' ? 'Los destacados se han guardado. El nombre y el usuario, no.' : 'No se ha guardado nada.',
    };
  }
  if (highlights === 'failed') {
    return {
      ok: false,
      message: profile === 'saved' ? 'El nombre y el usuario se han guardado. Los destacados, no.' : 'No se han guardado los destacados.',
    };
  }
  return { ok: true, message: 'Cambios guardados.' };
}

/** Marca o desmarca un viaje sin pasar del máximo. */
export function toggleHighlight(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((other) => other !== id);
  return selected.length >= MAX_HIGHLIGHTS ? [...selected] : [...selected, id];
}

export const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);
