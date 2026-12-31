import { create } from 'zustand';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { forgetNext } from '@/lib/intent';
import { createAuthMiddleware, createSession, isSessionRejected, type RefreshResult } from '@/lib/session';

export type User = components['schemas']['MeView'];

interface AuthState {
  status: 'unknown' | 'anonymous' | 'authenticated';
  user: User | null;
  /**
   * «Salir» está en marcha: la navegación a la portada aún no ha terminado y la sesión se cierra al
   * llegar. Mientras dure, las páginas protegidas aún montadas no redirigen al login.
   */
  signingOut: boolean;
}

export const useAuth = create<AuthState>(() => ({ status: 'unknown', user: null, signingOut: false }));

export function beginSignOut(): void {
  useAuth.setState({ signingOut: true });
}

/** La navegación se canceló o la portada ya está pintada. */
export function endSignOut(): void {
  useAuth.setState({ signingOut: false });
}

/**
 * Si la navegación acaba en una ruta que no es la portada, «Salir» ya no va a completarse: se
 * apaga el flag para que las páginas protegidas no se queden en blanco.
 */
export function settleSignOut(previousPath: string, currentPath: string): void {
  if (previousPath !== currentPath && currentPath !== '/') endSignOut();
}

/** Cierra la sesión si «Salir» está en marcha. Lo llama la portada al cargar, cuando la navegación ya ha llegado. */
export async function completeSignOut(): Promise<void> {
  if (!useAuth.getState().signingOut) return;
  try {
    await logout();
  } catch {
    // Sin respuesta del servidor la sesión local se cierra igualmente (lo hace logout).
  }
}

export const CSRF_HEADER = { 'X-Requested-With': 'tripmap' } as const;

/**
 * Indicio no sensible de que este navegador tuvo sesión (no guarda ningún token). Sirve para
 * que, al arrancar, un 401 del refresh se reintente una vez: puede ser la ventana de gracia
 * de otra pestaña que acaba de rotar la cookie.
 */
export const SESSION_HINT_KEY = 'tripmap_had_session';

function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) !== null;
  } catch {
    return false;
  }
}

function setSessionHint(present: boolean): void {
  try {
    if (present) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Sin almacenamiento: solo se pierde el reintento del arranque.
  }
}

async function requestRefresh(): Promise<RefreshResult> {
  try {
    const { data, response } = await api.POST('/api/v1/auth/refresh', {
      params: { header: CSRF_HEADER },
      credentials: 'same-origin',
    });
    // Antes de mirar `data`: un 204 es un 2xx sin cuerpo, no una sesión renovada.
    if (response.status === 204 || data === undefined) return { ok: false, status: response.status };
    setSessionHint(true);
    return { ok: true, accessToken: data.accessToken, expiresIn: data.expiresIn };
  } catch {
    return { ok: false, status: 0 };
  }
}

function setAnonymous(): void {
  useAuth.setState({ status: 'anonymous', user: null });
}

function signedOut(): void {
  setSessionHint(false);
  setAnonymous();
}

const session = createSession({ refresh: requestRefresh, onSignedOut: signedOut });
api.use(createAuthMiddleware(session));

type UserLoad = 'loaded' | 'rejected' | 'unavailable';

async function loadUser(): Promise<UserLoad> {
  try {
    const { data, response } = await api.GET('/api/v1/me');
    if (data !== undefined) {
      useAuth.setState({ status: 'authenticated', user: data });
      return 'loaded';
    }
    if (isSessionRejected(response.status)) {
      session.clear();
      signedOut();
      return 'rejected';
    }
  } catch {
    // Sin respuesta: no se sabe nada de la sesión.
  }
  return 'unavailable';
}

/** Vuelve a leer `/me`: por ejemplo, para que `emailVerified` cambie tras confirmar el email. */
export async function refreshUser(): Promise<void> {
  await loadUser();
}

/** El arranque solo decide si nadie lo ha hecho antes: un login puede haber entrado mientras el refresh seguía en curso. */
function settleAnonymous(): void {
  if (useAuth.getState().status === 'unknown') setAnonymous();
}

let starting: Promise<void> | null = null;

/** Recupera la sesión desde la cookie de refresh. Se llama una vez al cargar; las siguientes devuelven la misma promesa. */
export function initAuth(): Promise<void> {
  // Quien nunca ha tenido sesión no espera una ventana de gracia que no existe.
  starting ??= (async () => {
    const token = await session.renew({ retry: hasSessionHint() });
    if (token === null) {
      settleAnonymous();
      return;
    }
    // Si /me no está disponible ahora (429, 5xx, red) la sesión sigue: solo se pinta anónimo.
    if ((await loadUser()) === 'unavailable') settleAnonymous();
  })();
  return starting;
}
export type AuthResult = { ok: true } | { ok: false; status: number; body: unknown };

export async function login(email: string, password: string): Promise<AuthResult> {
  const { data, response, error } = await api.POST('/api/v1/auth/login', { body: { email, password }, credentials: 'same-origin' });
  if (data === undefined) return { ok: false, status: response.status, body: error };
  return (await startSession(data)) ? { ok: true } : { ok: false, status: 0, body: null };
}

/**
 * Instala la sesión que acaba de abrir la API (login o restablecer la contraseña) y carga el usuario.
 * El `clear` descarta una renovación en curso con la cookie anterior: si el servidor ya la revocó,
 * su 401 cerraría la sesión nueva. `false` si `/me` falla.
 */
export async function startSession(token: { accessToken: string; expiresIn: number }): Promise<boolean> {
  session.clear();
  session.setToken(token.accessToken, token.expiresIn);
  setSessionHint(true);
  return (await loadUser()) === 'loaded';
}

export async function register(account: components['schemas']['RegisterRequest']): Promise<AuthResult> {
  const { response, error } = await api.POST('/api/v1/auth/register', { body: account });
  return response.status === 202 ? { ok: true } : { ok: false, status: response.status, body: error };
}

/** Pone o cambia el nombre visible y el @usuario; el usuario de la sesión queda al día con la respuesta. */
export async function updateProfile(profile: components['schemas']['ProfileRequest']): Promise<AuthResult> {
  try {
    const { data, response, error } = await api.PUT('/api/v1/me/profile', { body: profile });
    if (data === undefined) return { ok: false, status: response.status, body: error };
    useAuth.setState({ user: data });
    return { ok: true };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

/** Borra la cuenta con su email y, si la tiene, su contraseña. Si sale bien, la sesión se da por cerrada. */
export async function deleteAccount(email: string, password: string): Promise<AuthResult> {
  const { response, error } = await api.DELETE('/api/v1/me', {
    body: { email, password: password === '' ? null : password },
    credentials: 'same-origin',
  });
  if (response.status !== 204) return { ok: false, status: response.status, body: error };
  session.clear();
  signedOut();
  forgetNext();
  return { ok: true };
}

/** Olvida la sesión de este navegador sin avisar al servidor: para cuando él ya la ha revocado. */
export function clearLocalSession(): void {
  session.clear();
  signedOut();
  forgetNext();
}

export async function logout(): Promise<void> {
  try {
    await api.POST('/api/v1/auth/logout', { params: { header: CSRF_HEADER }, credentials: 'same-origin' });
  } finally {
    session.clear();
    signedOut();
    forgetNext();
  }
}
