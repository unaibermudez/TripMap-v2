import { problemType } from '@/lib/problem';

const PREFIX = 'urn:tripmap:problem:';

export const INVALID_EMAIL_TOKEN = `${PREFIX}invalid-email-token`;
export const VERIFICATION_NEEDS_SESSION = `${PREFIX}verification-needs-session`;
export const EMAIL_NOT_VERIFIED = `${PREFIX}email-not-verified`;

/** 403 `email-not-verified`: la exigencia de email verificado frena publicar o subir fotos. */
export function isEmailNotVerified(status: number, body: unknown): boolean {
  return status === 403 && problemType(body) === EMAIL_NOT_VERIFIED;
}

export type VerifyOutcome = 'verified' | 'needs-session' | 'invalid' | 'limited' | 'error';

/** Qué hacer con la respuesta de `POST /auth/verify-email`. */
export function verifyOutcome(status: number, body: unknown): VerifyOutcome {
  if (status === 204) return 'verified';
  if (status === 400 && problemType(body) === INVALID_EMAIL_TOKEN) return 'invalid';
  if (status === 403 && problemType(body) === VERIFICATION_NEEDS_SESSION) return 'needs-session';
  return status === 429 ? 'limited' : 'error';
}

export type ResetOutcome = 'signed-in' | 'invalid-token' | 'invalid-password' | 'limited' | 'error';

/** Qué hacer con la respuesta de `POST /auth/password-reset/confirm`. Un 200 trae la sesión nueva, como el login. */
export function resetOutcome(status: number, body: unknown): ResetOutcome {
  if (status === 200) return 'signed-in';
  if (status === 400) return problemType(body) === INVALID_EMAIL_TOKEN ? 'invalid-token' : 'invalid-password';
  return status === 429 ? 'limited' : 'error';
}

export type ResendOutcome = 'sent' | 'limited' | 'error';

/** Qué hacer con la respuesta de `POST /me/verify-email` (el reenvío). */
export function resendOutcome(status: number): ResendOutcome {
  if (status === 202) return 'sent';
  return status === 429 ? 'limited' : 'error';
}

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

/** Error de la contraseña nueva que se ve sin preguntar al servidor. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`;
  if (password.length > MAX_PASSWORD) return `La contraseña no puede pasar de ${MAX_PASSWORD} caracteres.`;
  return null;
}

const MAX_TOKEN = 100;

/** El token de `?token=` de una query, o `null` si falta o no cabe en lo que acepta la API. */
export function tokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get('token')?.trim() ?? '';
  return token === '' || token.length > MAX_TOKEN ? null : token;
}

/**
 * El token de verificación que espera a que se entre. Vive en `sessionStorage` (solo esta pestaña,
 * nunca la URL ni `next`) y caduca antes que el propio token (48 h): lo justo para entrar.
 */
const PENDING_KEY = 'tripmap_pending_email_token';
export const PENDING_TTL_MS = 60 * 60 * 1000;

type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function savePendingToken(storage: TokenStorage, token: string, now: number): void {
  try {
    storage.setItem(PENDING_KEY, JSON.stringify({ token, expiresAt: now + PENDING_TTL_MS }));
  } catch {
    // Sin almacenamiento solo se pierde el reintento tras entrar.
  }
}

/** El token guardado, o `null` si no hay o ha caducado (que además se borra). */
export function loadPendingToken(storage: TokenStorage, now: number): string | null {
  try {
    const raw = storage.getItem(PENDING_KEY);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value === 'object' && value !== null && 'token' in value && 'expiresAt' in value) {
      const { token, expiresAt } = value;
      if (typeof token === 'string' && typeof expiresAt === 'number' && expiresAt > now) return token;
    }
    storage.removeItem(PENDING_KEY);
  } catch {
    // Valor corrupto o almacenamiento no disponible: como si no hubiera.
  }
  return null;
}

export function clearPendingToken(storage: TokenStorage): void {
  try {
    storage.removeItem(PENDING_KEY);
  } catch {
    // Nada que borrar.
  }
}
