import createClient from 'openapi-fetch';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthMiddleware, createSession, type RefreshResult } from '@/lib/session';

const ok = (accessToken: string, expiresIn = 900): RefreshResult => ({ ok: true, accessToken, expiresIn });
const unauthorized: RefreshResult = { ok: false, status: 401 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createSession', () => {
  it('comparte una sola renovación entre varias peticiones a la vez', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('nuevo')));
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    const tokens = await Promise.all([session.renew(), session.renew(), session.renew()]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(tokens).toEqual(['nuevo', 'nuevo', 'nuevo']);
    expect(session.getToken()).toBe('nuevo');
  });

  it('permite una renovación nueva cuando termina la anterior', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('t')));
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    await session.renew();
    await session.renew();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('reintenta una vez tras un 401 y se queda con el token del segundo intento', async () => {
    const refresh = vi.fn<() => Promise<RefreshResult>>().mockResolvedValueOnce(unauthorized).mockResolvedValueOnce(ok('b'));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut, retryDelayMs: 1000 });
    const result = session.renew();
    await vi.advanceTimersByTimeAsync(999);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe('b');
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('cierra la sesión si el refresh falla dos veces con 401', async () => {
    const refresh = vi.fn(() => Promise.resolve(unauthorized));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut, retryDelayMs: 100 });
    session.setToken('viejo', 900);
    const result = session.renew();
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(session.getToken()).toBeNull();
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('sin reintento (arranque de la app) un 401 cierra la sesión de inmediato', async () => {
    const refresh = vi.fn(() => Promise.resolve(unauthorized));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    expect(await session.renew({ retry: false })).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('un 204 (no hay sesión) cierra sin reintentar ni dejar token', async () => {
    const refresh = vi.fn(async (): Promise<RefreshResult> => ({ ok: false, status: 204 }));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    expect(await session.renew()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    expect(session.getToken()).toBeNull();
  });

  it('un fallo de red no cierra la sesión ni borra el token', async () => {
    const refresh = vi.fn(() => Promise.resolve<RefreshResult>({ ok: false, status: 0 }));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    session.setToken('viejo', 900);
    expect(await session.renew()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(session.getToken()).toBe('viejo');
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('renueva solo antes de que caduque el token', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('siguiente', 900)));
    const session = createSession({ refresh, onSignedOut: vi.fn(), renewMarginMs: 60_000 });
    session.setToken('primero', 900);
    await vi.advanceTimersByTimeAsync(839_999);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(session.getToken()).toBe('siguiente');
    // y deja programada la siguiente
    await vi.advanceTimersByTimeAsync(840_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it.each([403])('un %i del refresh también cierra la sesión', async (status) => {
    const refresh = vi.fn(() => Promise.resolve<RefreshResult>({ ok: false, status }));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    session.setToken('viejo', 900);
    expect(await session.renew({ retry: false })).toBeNull();
    expect(session.getToken()).toBeNull();
    expect(onSignedOut).toHaveBeenCalledTimes(1);
  });

  it.each([429, 500, 502, 503])('un %i del refresh no cierra la sesión', async (status) => {
    const refresh = vi.fn(() => Promise.resolve<RefreshResult>({ ok: false, status }));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    session.setToken('viejo', 900);
    expect(await session.renew()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(session.getToken()).toBe('viejo');
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('una renovación en curso no guarda token ni programa temporizador si se cerró la sesión', async () => {
    let finish: (result: RefreshResult) => void = () => {};
    const refresh = vi.fn(() => new Promise<RefreshResult>((resolve) => (finish = resolve)));
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    session.setToken('a', 900);
    const pending = session.renew();
    session.clear(); // logout mientras el refresh vuela
    finish(ok('tardío', 900));
    expect(await pending).toBeNull();
    expect(session.getToken()).toBeNull();
    await vi.advanceTimersByTimeAsync(900_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('una renovación descartada por el logout no avisa de cierre de sesión aunque dé 401', async () => {
    let finish: (result: RefreshResult) => void = () => {};
    const refresh = vi.fn(() => new Promise<RefreshResult>((resolve) => (finish = resolve)));
    const onSignedOut = vi.fn();
    const session = createSession({ refresh, onSignedOut });
    const pending = session.renew({ retry: false });
    session.clear();
    finish(unauthorized);
    expect(await pending).toBeNull();
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('tras un clear, una renovación nueva no se une a la descartada', async () => {
    const finishers: ((result: RefreshResult) => void)[] = [];
    const refresh = vi.fn(() => new Promise<RefreshResult>((resolve) => finishers.push(resolve)));
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    const stale = session.renew();
    session.clear();
    const fresh = session.renew();
    expect(refresh).toHaveBeenCalledTimes(2);
    finishers[0]?.(ok('viejo'));
    finishers[1]?.(ok('nuevo'));
    expect(await stale).toBeNull();
    expect(await fresh).toBe('nuevo');
    expect(session.getToken()).toBe('nuevo');
  });

  it('clear cancela el temporizador', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('x')));
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    session.setToken('a', 900);
    session.clear();
    await vi.advanceTimersByTimeAsync(900_000);
    expect(refresh).not.toHaveBeenCalled();
    expect(session.getToken()).toBeNull();
  });
});

describe('createAuthMiddleware', () => {
  interface Call {
    url: string;
    authorization: string | null;
    body: string;
  }

  function setup(responder: (call: Call, index: number) => Response, refresh: () => Promise<RefreshResult>) {
    const calls: Call[] = [];
    const session = createSession({ refresh, onSignedOut: vi.fn() });
    const fetchImpl: typeof fetch = async (input) => {
      const request = input as Request;
      const call = { url: new URL(request.url).pathname, authorization: request.headers.get('Authorization'), body: await request.text() };
      calls.push(call);
      return responder(call, calls.length - 1);
    };
    const client = createClient<Record<string, never>>({ baseUrl: 'http://localhost', fetch: fetchImpl });
    client.use(createAuthMiddleware(session, fetchImpl));
    return { calls, session, client: client as unknown as { GET: (path: string) => Promise<{ response: Response }>; POST: (path: string, init: { body: unknown }) => Promise<{ response: Response }> } };
  }

  it('añade el Bearer y reintenta una vez tras un 401 con el token nuevo', async () => {
    const { calls, session, client } = setup(
      (call) => new Response(null, { status: call.authorization === 'Bearer b' ? 200 : 401 }),
      () => Promise.resolve(ok('b')),
    );
    session.setToken('a', 900);
    const { response } = await client.POST('/api/v1/trips', { body: { title: 'x' } });
    expect(response.status).toBe(200);
    expect(calls.map((c) => c.authorization)).toEqual(['Bearer a', 'Bearer b']);
    expect(calls[1]?.body).toBe('{"title":"x"}');
  });

  it('varias peticiones con 401 a la vez provocan un único refresh', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('b')));
    const { calls, session, client } = setup(
      (call) => new Response(null, { status: call.authorization === 'Bearer b' ? 200 : 401 }),
      refresh,
    );
    session.setToken('a', 900);
    const responses = await Promise.all([client.GET('/api/v1/me'), client.GET('/api/v1/trips'), client.GET('/api/v1/trips')]);
    expect(responses.map((r) => r.response.status)).toEqual([200, 200, 200]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(6);
  });

  it('no reintenta más de una vez', async () => {
    const { calls, session, client } = setup(() => new Response(null, { status: 401 }), () => Promise.resolve(ok('b')));
    session.setToken('a', 900);
    const { response } = await client.GET('/api/v1/me');
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(2);
  });

  it('no toca las rutas de auth ni renueva sin sesión', async () => {
    const refresh = vi.fn(() => Promise.resolve(ok('b')));
    const { calls, session, client } = setup(() => new Response(null, { status: 401 }), refresh);
    session.setToken('a', 900);
    await client.POST('/api/v1/auth/login', { body: {} });
    expect(calls[0]?.authorization).toBeNull();
    session.clear();
    await client.GET('/api/v1/trips');
    expect(refresh).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  it('en las rutas de conectar un asistente sí pone el token y reintenta', async () => {
    const { calls, session, client } = setup(
      (call) => new Response(null, { status: call.authorization === 'Bearer b' ? 200 : 401 }),
      () => Promise.resolve(ok('b')),
    );
    session.setToken('a', 900);
    const { response } = await client.POST('/api/v1/auth/connection-requests/1/approve', { body: { publish: false } });
    expect(response.status).toBe(200);
    expect(calls.map((c) => c.authorization)).toEqual(['Bearer a', 'Bearer b']);
  });
});
