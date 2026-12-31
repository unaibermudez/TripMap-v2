import type { Middleware } from 'openapi-fetch';

export type RefreshResult =
  | { ok: true; accessToken: string; expiresIn: number }
  /** `status` 0: fallo de red, no una respuesta del servidor. 204: no hay sesión. */
  | { ok: false; status: number };

export interface SessionOptions {
  /** Pide un token nuevo con la cookie de refresh. No debe lanzar. */
  refresh: () => Promise<RefreshResult>;
  /** Se llama cuando el servidor da por cerrada la sesión. */
  onSignedOut: () => void;
  /** Espera entre el primer 401 del refresh y su reintento (ventana de gracia de dos pestañas). */
  retryDelayMs?: number;
  /** Cuánto antes de que caduque el token se renueva. */
  renewMarginMs?: number;
}

export interface Session {
  getToken: () => string | null;
  /** Guarda un token recién obtenido (login) y programa su renovación. */
  setToken: (accessToken: string, expiresIn: number) => void;
  /** Renueva con la cookie. Varias llamadas a la vez comparten una sola petición. Devuelve el token nuevo o `null`. */
  renew: (options?: { retry?: boolean }) => Promise<string | null>;
  /** Olvida el token y cancela el temporizador, sin avisar a `onSignedOut`. */
  clear: () => void;
}

const DEFAULT_RETRY_DELAY_MS = 1_500;
const DEFAULT_RENEW_MARGIN_MS = 60_000;

/** El servidor ha dado por no válida la sesión (a diferencia de un error pasajero). */
export function isSessionRejected(status: number): boolean {
  return status === 401 || status === 403;
}

/** El token solo vive aquí, en memoria: ni localStorage ni sessionStorage. */
export function createSession(options: SessionOptions): Session {
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const renewMarginMs = options.renewMarginMs ?? DEFAULT_RENEW_MARGIN_MS;
  let token: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<string | null> | null = null;
  // Sube con cada clear(): una renovación en curso que ve otro valor al terminar
  // es de una sesión que ya se cerró y descarta su resultado.
  let generation = 0;

  function clear(): void {
    generation++;
    token = null;
    inflight = null;
    clearTimeout(timer);
    timer = undefined;
  }

  function setToken(accessToken: string, expiresIn: number): void {
    token = accessToken;
    clearTimeout(timer);
    const lifetimeMs = expiresIn * 1000;
    // Con un token muy corto, la mitad de su vida: nunca un bucle de renovaciones.
    const delay = Math.max(lifetimeMs - renewMarginMs, lifetimeMs / 2);
    timer = setTimeout(() => void renew(), delay);
  }

  async function attempt(retry: boolean): Promise<string | null> {
    const started = generation;
    let result = await options.refresh();
    if (!result.ok && retry && result.status === 401) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      if (generation !== started) return null;
      result = await options.refresh();
    }
    if (generation !== started) return null;
    if (result.ok) {
      setToken(result.accessToken, result.expiresIn);
      return result.accessToken;
    }
    // Solo el servidor decide que no hay sesión: 204 si no llega la cookie, 401 o 403 si no
    // vale. Un 429, un 5xx o un fallo de red no dicen nada de la cookie: la sesión sigue y
    // se reintenta más tarde.
    if (result.status === 204 || isSessionRejected(result.status)) {
      clear();
      options.onSignedOut();
    }
    return null;
  }

  function renew({ retry = true }: { retry?: boolean } = {}): Promise<string | null> {
    if (inflight !== null) return inflight;
    const promise: Promise<string | null> = attempt(retry).finally(() => {
      if (inflight === promise) inflight = null;
    });
    inflight = promise;
    return promise;
  }
  return { getToken: () => token, setToken, renew, clear };
}

const AUTH_PATH = '/api/v1/auth/';
/** La excepción: cuelgan de `/auth/` para que les llegue la cookie, pero piden el token como las demás. */
const CONNECTION_PATH = '/api/v1/auth/connection-requests/';

/**
 * Añade el Bearer y, ante un 401 en una petición autenticada, renueva y reintenta una vez.
 * Las rutas de `/auth/` quedan fuera (salvo las de conectar un asistente): un 401 del login es una
 * contraseña mala, no una sesión caducada.
 */
export function createAuthMiddleware(session: Session, fetchFn: typeof fetch = (...a) => fetch(...a)): Middleware {
  const pending = new Map<string, Request>();
  return {
    onRequest({ request, id }) {
      const path = new URL(request.url, 'http://localhost').pathname;
      if (path.startsWith(AUTH_PATH) && !path.startsWith(CONNECTION_PATH)) return undefined;
      const token = session.getToken();
      if (token === null) return undefined;
      request.headers.set('Authorization', `Bearer ${token}`);
      pending.set(id, request.clone());
      return request;
    },
    onError({ id }) {
      pending.delete(id);
      return undefined;
    },
    async onResponse({ response, id }) {
      const original = pending.get(id);
      pending.delete(id);
      if (original === undefined || response.status !== 401) return undefined;
      const token = await session.renew();
      if (token === null) return undefined;
      original.headers.set('Authorization', `Bearer ${token}`);
      return fetchFn(original);
    },
  };
}
