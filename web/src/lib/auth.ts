import { create } from 'zustand';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { createAuthMiddleware, createSession, type RefreshResult } from '@/lib/session';

export type User = components['schemas']['MeView'];

interface AuthState {
  status: 'unknown' | 'anonymous' | 'authenticated';
  user: User | null;
}

export const useAuth = create<AuthState>(() => ({ status: 'unknown', user: null }));

const CSRF_HEADER = { 'X-Requested-With': 'tripmap' } as const;

async function requestRefresh(): Promise<RefreshResult> {
  try {
    const { data, response } = await api.POST('/api/v1/auth/refresh', {
      params: { header: CSRF_HEADER },
      credentials: 'same-origin',
    });
    return data === undefined
      ? { ok: false, status: response.status }
      : { ok: true, accessToken: data.accessToken, expiresIn: data.expiresIn };
  } catch {
    return { ok: false, status: 0 };
  }
}

function setAnonymous(): void {
  useAuth.setState({ status: 'anonymous', user: null });
}

const session = createSession({ refresh: requestRefresh, onSignedOut: setAnonymous });
api.use(createAuthMiddleware(session));

async function loadUser(): Promise<boolean> {
  try {
    const { data } = await api.GET('/api/v1/me');
    if (data !== undefined) {
      useAuth.setState({ status: 'authenticated', user: data });
      return true;
    }
  } catch {
    // Sin respuesta: se trata igual que un 401.
  }
  session.clear();
  setAnonymous();
  return false;
}

let starting: Promise<void> | null = null;

/** Recupera la sesión desde la cookie de refresh. Se llama una vez al cargar; las siguientes devuelven la misma promesa. */
export function initAuth(): Promise<void> {
  // Sin reintento: quien no tiene sesión no debe esperar a una ventana de gracia que no existe.
  starting ??= (async () => {
    const token = await session.renew({ retry: false });
    if (token === null) setAnonymous();
    else await loadUser();
  })();
  return starting;
}

export type AuthResult = { ok: true } | { ok: false; status: number; body: unknown };

export async function login(email: string, password: string): Promise<AuthResult> {
  const { data, response, error } = await api.POST('/api/v1/auth/login', { body: { email, password }, credentials: 'same-origin' });
  if (data === undefined) return { ok: false, status: response.status, body: error };
  session.setToken(data.accessToken, data.expiresIn);
  return (await loadUser()) ? { ok: true } : { ok: false, status: 0, body: null };
}

export async function register(email: string, password: string): Promise<AuthResult> {
  const { response, error } = await api.POST('/api/v1/auth/register', { body: { email, password } });
  return response.status === 202 ? { ok: true } : { ok: false, status: response.status, body: error };
}

export async function logout(): Promise<void> {
  try {
    await api.POST('/api/v1/auth/logout', { params: { header: CSRF_HEADER }, credentials: 'same-origin' });
  } finally {
    session.clear();
    setAnonymous();
  }
}
