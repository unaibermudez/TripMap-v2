import { describe, expect, it } from 'vitest';
import {
  assistantAddress,
  clientDomain,
  connectionRequestId,
  lastUsedText,
  permissionChips,
  returnText,
  validityText, safeRedirect } from '@/lib/connections';

describe('la solicitud de conexión', () => {
  it('solo admite un identificador con forma de UUID', () => {
    expect(connectionRequestId('1b4e28ba-2fa1-11d2-883f-0016d3cca427')).toBe('1b4e28ba-2fa1-11d2-883f-0016d3cca427');
    for (const value of [null, '', 'abc', '../me', '1b4e28ba-2fa1-11d2-883f-0016d3cca427/approve']) {
      expect(connectionRequestId(value)).toBeNull();
    }
  });

  it('dice a dónde vuelve, y si es un programa del ordenador', () => {
    expect(returnText('claude.ai', false)).toBe('claude.ai');
    expect(returnText('localhost', true)).toBe('una app de tu ordenador (localhost)');
  });
});

describe('las conexiones', () => {
  it('saca el dominio del identificador del cliente', () => {
    expect(clientDomain('https://claude.ai/oauth/client.json')).toBe('claude.ai');
    expect(clientDomain('no es una dirección')).toBe('no es una dirección');
  });

  it('da la dirección que se copia', () => {
    expect(assistantAddress('https://tripmap.example')).toBe('https://tripmap.example/mcp');
  });

  it('pone una etiqueta por permiso', () => {
    expect(permissionChips({ canPublish: false, canDelete: false }).map((chip) => chip.label)).toEqual(['Leer, crear y editar']);
    expect(permissionChips({ canPublish: true, canDelete: true }).map((chip) => chip.label)).toEqual([
      'Leer, crear y editar',
      'Publicar',
      'Borrar',
    ]);
  });

  it('cuenta el último uso en la hora local', () => {
    const now = new Date(2026, 11, 31, 18, 0);
    expect(lastUsedText(new Date(2026, 11, 31, 10, 12).toISOString(), now)).toBe('Usado hoy a las 10:12');
    expect(lastUsedText(new Date(2026, 11, 21, 23, 0).toISOString(), now)).toBe('Usado el 21 de diciembre');
    expect(lastUsedText(null, now)).toBe('Todavía sin usar');
  });

  it('dice desde cuándo está conectado y cuándo caduca', () => {
    const at = (month: number, day: number) => new Date(2026, month, day, 12).toISOString();
    expect(validityText(at(11, 2), at(14, 2))).toBe('Conectado el 2 de diciembre · caduca el 2 de marzo');
  });
});

describe('safeRedirect', () => {
  it('admite https y el http de este ordenador', () => {
    for (const url of ['https://claude.ai/cb?code=a', 'http://localhost:49152/cb', 'http://127.0.0.1/cb']) expect(safeRedirect(url)).toBe(true);
  });

  it('rechaza lo demás', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,a', 'http://claude.ai/cb', 'http://localhost.example.com/cb', 'app://cb', '/mi-cuenta', '']) {
      expect(safeRedirect(url)).toBe(false);
    }
  });
});
