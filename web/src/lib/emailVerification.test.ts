import { describe, expect, it } from 'vitest';
import {
  clearPendingToken,
  EMAIL_NOT_VERIFIED,
  INVALID_EMAIL_TOKEN,
  isEmailNotVerified,
  loadPendingToken,
  passwordProblem,
  PENDING_TTL_MS,
  resendOutcome,
  resetOutcome,
  savePendingToken,
  tokenFromSearch,
  VERIFICATION_NEEDS_SESSION,
  verifyOutcome,
} from '@/lib/emailVerification';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('verifyOutcome', () => {
  it('distingue los cuatro finales por estado y tipo', () => {
    expect(verifyOutcome(204, undefined)).toBe('verified');
    expect(verifyOutcome(400, { type: INVALID_EMAIL_TOKEN })).toBe('invalid');
    expect(verifyOutcome(403, { type: VERIFICATION_NEEDS_SESSION })).toBe('needs-session');
    expect(verifyOutcome(429, undefined)).toBe('limited');
  });

  it('un 400 o un 403 de otro tipo no es de este flujo', () => {
    expect(verifyOutcome(400, { type: 'about:blank' })).toBe('error');
    expect(verifyOutcome(403, { type: EMAIL_NOT_VERIFIED })).toBe('error');
    expect(verifyOutcome(500, null)).toBe('error');
  });
});

describe('resetOutcome', () => {
  it('un 200 es la sesión abierta; un 400 con el tipo del token, un enlace caducado; sin él, una contraseña no válida', () => {
    expect(resetOutcome(200, undefined)).toBe('signed-in');
    expect(resetOutcome(204, undefined)).toBe('error');
    expect(resetOutcome(400, { type: INVALID_EMAIL_TOKEN })).toBe('invalid-token');
    expect(resetOutcome(400, { errors: [{ pointer: '/password', message: 'corta' }] })).toBe('invalid-password');
    expect(resetOutcome(429, null)).toBe('limited');
    expect(resetOutcome(500, null)).toBe('error');
  });
});

describe('resendOutcome e isEmailNotVerified', () => {
  it('mapea 202, 429 y el resto', () => {
    expect(resendOutcome(202)).toBe('sent');
    expect(resendOutcome(429)).toBe('limited');
    expect(resendOutcome(401)).toBe('error');
  });

  it('solo el 403 con su tipo cuenta como email sin verificar', () => {
    expect(isEmailNotVerified(403, { type: EMAIL_NOT_VERIFIED })).toBe(true);
    expect(isEmailNotVerified(403, { type: 'about:blank' })).toBe(false);
    expect(isEmailNotVerified(400, { type: EMAIL_NOT_VERIFIED })).toBe(false);
  });
});

describe('passwordProblem', () => {
  it('pide de 10 a 128 caracteres', () => {
    expect(passwordProblem('corta')).toBe('La contraseña tiene que tener al menos 10 caracteres.');
    expect(passwordProblem('a'.repeat(10))).toBeNull();
    expect(passwordProblem('a'.repeat(129))).toContain('128');
  });
});

describe('tokenFromSearch', () => {
  it('lee el token y rechaza lo vacío o demasiado largo', () => {
    expect(tokenFromSearch('?token=abc_DEF-1')).toBe('abc_DEF-1');
    expect(tokenFromSearch('?x=1')).toBeNull();
    expect(tokenFromSearch('?token=')).toBeNull();
    expect(tokenFromSearch(`?token=${'a'.repeat(101)}`)).toBeNull();
  });
});

describe('token pendiente', () => {
  it('se guarda, se lee y se borra', () => {
    const storage = memoryStorage();
    savePendingToken(storage, 'tok', 1000);
    expect(loadPendingToken(storage, 1000 + PENDING_TTL_MS - 1)).toBe('tok');
    clearPendingToken(storage);
    expect(loadPendingToken(storage, 1000)).toBeNull();
  });

  it('caduca y al leerlo caducado se borra', () => {
    const storage = memoryStorage();
    savePendingToken(storage, 'tok', 1000);
    expect(loadPendingToken(storage, 1000 + PENDING_TTL_MS)).toBeNull();
    expect(storage.length).toBe(0);
  });

  it('un valor corrupto o un almacenamiento que falla equivale a no tener token', () => {
    const storage = memoryStorage();
    storage.setItem('tripmap_pending_email_token', '{no es json');
    expect(loadPendingToken(storage, 1)).toBeNull();
    const broken: Storage = { ...memoryStorage(), getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
    expect(loadPendingToken(broken, 1)).toBeNull();
    expect(() => savePendingToken(broken, 'tok', 1)).not.toThrow();
  });
});
