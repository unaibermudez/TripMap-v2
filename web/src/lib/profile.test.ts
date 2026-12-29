import { describe, expect, it } from 'vitest';
import { needsProfile, profileFieldErrors, requiresProfile, saveSummary, toggleHighlight } from '@/lib/profile';

describe('needsProfile', () => {
  it('solo pide el perfil con usuario y sin nombre de usuario', () => {
    expect(needsProfile(null)).toBe(false);
    expect(needsProfile({ username: 'ana' })).toBe(false);
    expect(needsProfile({ username: null })).toBe(true);
  });
});

describe('requiresProfile', () => {
  it('deja ver lo público, entrar y leer los textos legales', () => {
    for (const path of ['/', '/t/islandia', '/s/abc', '/u/ana', '/mi-cuenta', '/login', '/registro', '/auth/callback', '/privacidad', '/condiciones']) {
      expect(requiresProfile(path, ''), path).toBe(false);
    }
  });

  it('lo pide en lo propio', () => {
    for (const path of ['/mis-viajes', '/mis-viajes/1/editar', '/editar-perfil', '/admin']) {
      expect(requiresProfile(path, ''), path).toBe(true);
    }
  });

  it('lo pide para copiar un itinerario, también en una página pública', () => {
    expect(requiresProfile('/t/islandia', '?copiar=islandia&desde=2027-05-01')).toBe(true);
    expect(requiresProfile('/', '?copiar=islandia')).toBe(true);
  });
});

describe('profileFieldErrors', () => {
  const violation = (pointer: string, code: string) => ({ pointer, code, message: 'texto del servidor' });

  it('distingue ocupado, reservado y tope por el type', () => {
    const of = (kind: string) =>
      profileFieldErrors({ type: `urn:tripmap:problem:username-${kind}`, errors: [violation('/username', `username-${kind}`)] })['username'];
    expect(of('taken')).toContain('cogido');
    expect(of('reserved')).toContain('reservado');
    expect(of('limit')).toContain('máximo');
  });

  it('traduce el formato y el nombre por el code', () => {
    const fields = profileFieldErrors({ errors: [violation('/username', 'pattern'), violation('/displayName', 'visible-text')] });
    expect(fields['username']).toContain('3 a 20');
    expect(fields['displayName']).toContain('visible');
  });

  it('deja el mensaje del servidor en lo demás', () => {
    expect(profileFieldErrors({ errors: [violation('/email', 'email')] })).toEqual({ email: 'texto del servidor' });
  });
});

describe('saveSummary', () => {
  it('dice qué se ha guardado cuando una de las dos falla', () => {
    expect(saveSummary('saved', 'failed').message).toBe('El nombre y el usuario se han guardado. Los destacados, no.');
    expect(saveSummary('failed', 'saved').message).toBe('Los destacados se han guardado. El nombre y el usuario, no.');
    expect(saveSummary('unchanged', 'failed').message).toBe('No se han guardado los destacados.');
    expect(saveSummary('failed', 'unchanged').ok).toBe(false);
    expect(saveSummary('unchanged', 'unchanged')).toEqual({ ok: true, message: 'Cambios guardados.' });
  });
});

describe('toggleHighlight', () => {
  it('marca hasta dos y desmarca', () => {
    expect(toggleHighlight(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleHighlight(['a', 'b'], 'c')).toEqual(['a', 'b']);
    expect(toggleHighlight(['a', 'b'], 'a')).toEqual(['b']);
  });
});
