import { describe, expect, it } from 'vitest';
import { isTripLimit, oauthErrorMessage, parseProblem, problemMessage, problemType, problemViolations, safeNext } from '@/lib/problem';

describe('parseProblem', () => {
  it('saca un mensaje por campo desde el JSON Pointer', () => {
    const problem = parseProblem({
      title: 'Petición no válida',
      errors: [
        { pointer: '/password', code: 'size', message: 'tamaño entre 10 y 128' },
        { pointer: '/password', code: 'other', message: 'segundo' },
        { pointer: '/email', code: 'email', message: 'El correo no es válido' },
      ],
    });
    expect(problem.fields).toEqual({ password: 'tamaño entre 10 y 128', email: 'El correo no es válido' });
  });

  it('también lee errors bajo properties', () => {
    expect(parseProblem({ properties: { errors: [{ pointer: '/title', message: 'vacío' }] } }).fields).toEqual({ title: 'vacío' });
  });

  it('tolera cuerpos que no son un problema', () => {
    expect(parseProblem('hola')).toEqual({ title: undefined, detail: undefined, fields: {} });
    expect(parseProblem(null).fields).toEqual({});
  });
});

describe('problemViolations', () => {
  it('devuelve todos los errores con su puntero completo', () => {
    expect(
      problemViolations({
        errors: [
          { pointer: '/chapters/0/stops/1/name', code: 'blank', message: 'vacío' },
          { pointer: '/chapters/0/stops/1/name', code: 'other', message: null },
        ],
      }),
    ).toEqual([
      { pointer: '/chapters/0/stops/1/name', message: 'vacío' },
      { pointer: '/chapters/0/stops/1/name', message: 'No es válido.' },
    ]);
  });

  it('lee errors bajo properties y tolera otros cuerpos', () => {
    expect(problemViolations({ properties: { errors: [{ pointer: '/chapters', message: 'm' }] } })).toEqual([{ pointer: '/chapters', message: 'm' }]);
    expect(problemViolations('hola')).toEqual([]);
    expect(problemViolations({ title: 'T' })).toEqual([]);
  });
});

describe('problemMessage', () => {
  it('prefiere el detalle, luego el título y luego el texto por defecto', () => {
    expect(problemMessage(parseProblem({ title: 'T', detail: 'D' }), 'F')).toBe('D');
    expect(problemMessage(parseProblem({ title: 'T' }), 'F')).toBe('T');
    expect(problemMessage(parseProblem({}), 'F')).toBe('F');
  });
});

describe('oauthErrorMessage', () => {
  it('conoce los cuatro códigos y descarta el resto', () => {
    for (const code of ['registration-closed', 'email-not-verified', 'account-disabled', 'oauth-failed', 'account-conflict']) {
      expect(oauthErrorMessage(code)).not.toBeNull();
    }
    expect(oauthErrorMessage('otro')).toBeNull();
    expect(oauthErrorMessage(null)).toBeNull();
  });
});

describe('safeNext', () => {
  it('acepta rutas internas y rechaza el resto', () => {
    expect(safeNext('/mis-viajes?x=1')).toBe('/mis-viajes?x=1');
    expect(safeNext('//evil.com')).toBe('/mis-viajes');
    expect(safeNext('https://evil.com')).toBe('/mis-viajes');
    expect(safeNext(null)).toBe('/mis-viajes');
    for (const next of ['/\\evil.com', '/\t/evil.com', '/\n/evil.com', '/..//evil.com', '/.//evil.com', 'javascript:alert(1)', 'data:text/html,x', '']) {
      expect(safeNext(next), JSON.stringify(next)).toBe('/mis-viajes');
    }
    expect(safeNext('/t/dolomitas?copiar=dolomitas&desde=2027-06-12')).toBe('/t/dolomitas?copiar=dolomitas&desde=2027-06-12');
  });
});

describe('problemType', () => {
  it('lee el type del problema y tolera cualquier otro cuerpo', () => {
    expect(problemType({ type: 'urn:tripmap:problem:invalid-email-token', status: 400 })).toBe('urn:tripmap:problem:invalid-email-token');
    expect(problemType({ status: 400 })).toBeUndefined();
    expect(problemType('hola')).toBeUndefined();
    expect(problemType(null)).toBeUndefined();
  });
});

describe('isTripLimit', () => {
  it('solo el límite de viajes, no otros límites ni otros errores', () => {
    const type = 'urn:tripmap:problem:quota-exceeded';
    expect(isTripLimit({ type, resource: 'trips' })).toBe(true);
    expect(isTripLimit({ type, resource: 'photos' })).toBe(false);
    expect(isTripLimit({ status: 409 })).toBe(false);
    expect(isTripLimit(undefined)).toBe(false);
  });
});
