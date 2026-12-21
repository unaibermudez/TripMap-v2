import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('@/api/client', () => ({ api: { POST: post } }));

const { confirmPasswordReset } = await import('@/api/emailVerification');

beforeEach(() => post.mockReset());

describe('confirmPasswordReset', () => {
  it('manda la petición same-origin, para que el navegador guarde la cookie de refresh, y devuelve la sesión', async () => {
    const session = { accessToken: 'a', expiresIn: 900, tokenType: 'Bearer' };
    post.mockResolvedValue({ data: session, response: { status: 200 } });
    await expect(confirmPasswordReset('t', 'p')).resolves.toEqual({ status: 200, body: undefined, session });
    expect(post).toHaveBeenCalledWith('/api/v1/auth/password-reset/confirm', {
      body: { token: 't', password: 'p' },
      credentials: 'same-origin',
    });
  });
});
