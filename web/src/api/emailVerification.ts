import { api } from '@/api/client';
import type { components } from '@/api/schema';

export type AccessToken = components['schemas']['AccessTokenResponse'];

/** Los envíos del flujo de correo. Un fallo de red es `status: 0`, no una excepción. */
export interface CallResult {
  status: number;
  body: unknown;
}

const CSRF_HEADER = { 'X-Requested-With': 'tripmap' } as const;

async function call(run: () => Promise<{ response: Response; error?: unknown }>): Promise<CallResult> {
  try {
    const { response, error } = await run();
    return { status: response.status, body: error };
  } catch {
    return { status: 0, body: null };
  }
}

/** La cookie de refresh decide si la sesión es de la cuenta del token: va `same-origin` y con la cabecera anti-CSRF. */
export function verifyEmail(token: string): Promise<CallResult> {
  return call(() => api.POST('/api/v1/auth/verify-email', { params: { header: CSRF_HEADER }, body: { token }, credentials: 'same-origin' }));
}

export function resendVerificationEmail(): Promise<CallResult> {
  return call(() => api.POST('/api/v1/me/verify-email'));
}

export function requestPasswordReset(email: string): Promise<CallResult> {
  return call(() => api.POST('/api/v1/auth/password-reset', { body: { email } }));
}

/** Si sale bien, la API abre sesión como en el login: `session` trae el token y la cookie de refresh queda puesta. */
export async function confirmPasswordReset(token: string, password: string): Promise<CallResult & { session?: AccessToken }> {
  try {
    const { data, response, error } = await api.POST('/api/v1/auth/password-reset/confirm', {
      body: { token, password },
      credentials: 'same-origin',
    });
    return { status: response.status, body: error, session: data };
  } catch {
    return { status: 0, body: null };
  }
}
