// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
const get = vi.fn();
vi.mock('@/api/client', () => ({ api: { POST: post, GET: get, use: vi.fn() } }));

const tokenResponse = { data: { accessToken: 'a', expiresIn: 900 }, response: { status: 200 } };
const me = { data: { id: 'u', email: 'e@example.com' }, response: { status: 200 } };
const status = (code: number) => ({ data: undefined, response: { status: code } });

async function load() {
  vi.resetModules();
  return import('@/lib/auth');
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  post.mockReset();
  get.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('initAuth', () => {
  it('con indicio de sesión reintenta una vez tras un 401 y entra', async () => {
    localStorage.setItem('tripmap_had_session', '1');
    post.mockResolvedValueOnce(status(401)).mockResolvedValueOnce(tokenResponse);
    get.mockResolvedValue(me);
    const { initAuth, useAuth } = await load();
    const done = initAuth();
    await vi.advanceTimersByTimeAsync(1_500);
    await done;
    expect(post).toHaveBeenCalledTimes(2);
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it('sin indicio de sesión un 401 no se reintenta', async () => {
    post.mockResolvedValue(status(401));
    const { initAuth, useAuth } = await load();
    await initAuth();
    expect(post).toHaveBeenCalledTimes(1);
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('dos 401 seguidos quitan el indicio', async () => {
    localStorage.setItem('tripmap_had_session', '1');
    post.mockResolvedValue(status(401));
    const { initAuth } = await load();
    const done = initAuth();
    await vi.advanceTimersByTimeAsync(1_500);
    await done;
    expect(localStorage.getItem('tripmap_had_session')).toBeNull();
  });

  it('un 5xx del refresh conserva el indicio', async () => {
    localStorage.setItem('tripmap_had_session', '1');
    post.mockResolvedValue(status(503));
    const { initAuth } = await load();
    await initAuth();
    expect(localStorage.getItem('tripmap_had_session')).toBe('1');
  });

  it('un 5xx de /me no cierra la sesión: conserva el indicio', async () => {
    post.mockResolvedValue(tokenResponse);
    get.mockResolvedValue(status(503));
    const { initAuth } = await load();
    await initAuth();
    expect(localStorage.getItem('tripmap_had_session')).toBe('1');
  });

  it('un 401 de /me cierra la sesión y quita el indicio', async () => {
    post.mockResolvedValue(tokenResponse);
    get.mockResolvedValue(status(401));
    const { initAuth, useAuth } = await load();
    await initAuth();
    expect(useAuth.getState().status).toBe('anonymous');
    expect(localStorage.getItem('tripmap_had_session')).toBeNull();
  });
});

describe('logout', () => {
  it('quita el indicio de sesión', async () => {
    post.mockResolvedValueOnce({ data: { accessToken: 'a', expiresIn: 900 }, response: { status: 200 } });
    get.mockResolvedValue(me);
    const { login, logout } = await load();
    await login('e@example.com', 'x');
    expect(localStorage.getItem('tripmap_had_session')).toBe('1');
    post.mockResolvedValueOnce({ data: undefined, response: { status: 204 } });
    await logout();
    expect(localStorage.getItem('tripmap_had_session')).toBeNull();
  });
});
describe('settleSignOut', () => {
  it('apaga signingOut si la navegación acaba fuera de la portada', async () => {
    const { beginSignOut, settleSignOut, useAuth } = await load();
    beginSignOut();
    settleSignOut('/mis-viajes', '/mis-viajes');
    expect(useAuth.getState().signingOut).toBe(true);
    settleSignOut('/mis-viajes', '/cuenta');
    expect(useAuth.getState().signingOut).toBe(false);
  });

  it('lo deja activo si la navegación llega a la portada', async () => {
    const { beginSignOut, settleSignOut, useAuth } = await load();
    beginSignOut();
    settleSignOut('/mis-viajes', '/');
    expect(useAuth.getState().signingOut).toBe(true);
  });
});

describe('login con el refresh del arranque pendiente', () => {
  it.each([
    ['200', tokenResponse],
    ['401', status(401)],
  ])('un %s que llega tarde no saca de la sesión nueva', async (_code, late) => {
    let answerRefresh: (value: unknown) => void = () => undefined;
    post.mockReturnValueOnce(new Promise((resolve) => (answerRefresh = resolve))).mockResolvedValueOnce(tokenResponse);
    get.mockResolvedValue(me);
    const { initAuth, login, useAuth } = await load();
    const starting = initAuth();
    await expect(login('e@example.com', 'x')).resolves.toEqual({ ok: true });
    answerRefresh(late);
    await starting;
    expect(useAuth.getState().status).toBe('authenticated');
    expect(localStorage.getItem('tripmap_had_session')).not.toBeNull();
  });
});

describe('startSession', () => {
  it('instala la sesión que abre la API y carga el usuario, como el login', async () => {
    get.mockResolvedValue(me);
    const { startSession, useAuth } = await load();
    await expect(startSession({ accessToken: 'nuevo', expiresIn: 900 })).resolves.toBe(true);
    expect(useAuth.getState().status).toBe('authenticated');
    expect(localStorage.getItem('tripmap_had_session')).toBe('1');
  });

  it('false si /me falla', async () => {
    get.mockResolvedValue(status(503));
    const { startSession } = await load();
    await expect(startSession({ accessToken: 'nuevo', expiresIn: 900 })).resolves.toBe(false);
  });
});
