import type { Middleware } from 'openapi-fetch';

export type RefreshResult =
  | { ok: true; accessToken: string; expiresIn: number }
  /** `status` 0: fallo de red, no una respuesta del servidor. */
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

/** El token solo vive aquí, en memoria: ni localStorage ni sessionStorage. */
export function createSession(options: SessionOptions): Session {
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const renewMarginMs = options.renewMarginMs ?? DEFAULT_RENEW_MARGIN_MS;
  let token: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<string | null> | null = null;

  function clear(): void {
    token = null;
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
    let result = await options.refresh();
    if (!result.ok && retry && result.status === 401) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      result = await options.refresh();
    }
    if (result.ok) {
      setToken(result.accessToken, result.expiresIn);
      return result.accessToken;
    }
    // Un fallo de red no cierra la sesión: la cookie puede seguir siendo buena.
    if (result.status !== 0) {
      clear();
      options.onSignedOut();
    }
    return null;
  }

  function renew({ retry = true }: { retry?: boolean } = {}): Promise<string | null> {
    inflight ??= attempt(retry).finally(() => {
      inflight = null;
    });
    return inflight;
  }

  return { getToken: () => token, setToken, renew, clear };
}

const AUTH_PATH = '/api/v1/auth/';

/**
 * Añade el Bearer y, ante un 401 en una petición autenticada, renueva y reintenta una vez.
 * Las rutas de `/auth/` quedan fuera: un 401 del login es una contraseña mala, no una sesión caducada.
 */
export function createAuthMiddleware(session: Session, fetchFn: typeof fetch = (...a) => fetch(...a)): Middleware {
  const pending = new Map<string, Request>();
  return {
    onRequest({ request, id }) {
      if (new URL(request.url, 'http://localhost').pathname.startsWith(AUTH_PATH)) return undefined;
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
