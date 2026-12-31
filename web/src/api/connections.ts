import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { CSRF_HEADER } from '@/lib/auth';
import { problemType } from '@/lib/problem';

export type ConnectionRequest = components['schemas']['ConnectionRequestView'];
export type ConnectionPermissions = components['schemas']['ConnectionPermissions'];
export type Connection = components['schemas']['McpConnectionView'];

export type RequestResult = { kind: 'ok'; request: ConnectionRequest } | { kind: 'expired' } | { kind: 'failed' };

/** `redirectTo`: la dirección del asistente a la que hay que ir. */
export type AnswerResult =
  | { kind: 'ok'; redirectTo: string }
  | { kind: 'expired' }
  | { kind: 'needs-session' }
  | { kind: 'full' }
  | { kind: 'failed' };

export async function fetchConnectionRequest(id: string): Promise<RequestResult> {
  try {
    const { data, response } = await api.GET('/api/v1/auth/connection-requests/{id}', { params: { path: { id } } });
    if (data !== undefined) return { kind: 'ok', request: data };
    return { kind: response.status === 404 ? 'expired' : 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

type Answer = Promise<{ data?: components['schemas']['ConnectionCallback']; error?: unknown; response: Response }>;

async function answer(request: Answer): Promise<AnswerResult> {
  try {
    const { data, error, response } = await request;
    if (data?.redirectTo !== undefined) return { kind: 'ok', redirectTo: data.redirectTo };
    if (response.status === 404) return { kind: 'expired' };
    if (response.status === 409) return { kind: 'full' };
    if (problemType(error) === 'urn:tripmap:problem:connection-needs-session') return { kind: 'needs-session' };
    return { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

export const approveConnection = (id: string, permissions: ConnectionPermissions): Promise<AnswerResult> =>
  answer(
    api.POST('/api/v1/auth/connection-requests/{id}/approve', {
      params: { header: CSRF_HEADER, path: { id } },
      body: permissions,
      credentials: 'same-origin',
    }),
  );

export const cancelConnection = (id: string): Promise<AnswerResult> =>
  answer(api.POST('/api/v1/auth/connection-requests/{id}/cancel', { params: { path: { id } } }));

/** Las conexiones de la cuenta, o `null` si no se han podido leer. */
export async function fetchConnections(): Promise<Connection[] | null> {
  try {
    const { data } = await api.GET('/api/v1/me/connections');
    return data ?? null;
  } catch {
    return null;
  }
}

/** `true` si la conexión ya no está, también cuando otra pestaña la había quitado. */
export async function disconnectAssistant(id: string): Promise<boolean> {
  try {
    const { response } = await api.DELETE('/api/v1/me/connections/{id}', { params: { path: { id } } });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}
