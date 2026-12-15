import { describe, expect, it } from 'vitest';
import { EXPIRY_OPTIONS, linkDetail, linkTitle, linksNotice, shareUrl, statusLabel, type ShareLink } from '@/lib/shareLinks';

const NOW = new Date('2026-12-15T10:00:00Z');

function link(overrides: Partial<ShareLink>): ShareLink {
  return { id: 'l1', status: 'ACTIVE', createdAt: '2026-12-12T09:00:00Z', expiresAt: null, revokedAt: null, ...overrides };
}

describe('shareUrl', () => {
  it('une el origen, /s/ y el token', () => {
    expect(shareUrl('https://tripmap.example', 'abc')).toBe('https://tripmap.example/s/abc');
  });
});

describe('linkDetail', () => {
  it('cuenta los días que quedan, redondeando hacia abajo', () => {
    expect(linkDetail(link({ expiresAt: '2026-12-21T10:00:01Z' }), NOW)).toBe('Caduca en 6 días');
    expect(linkDetail(link({ expiresAt: '2026-12-16T12:00:00Z' }), NOW)).toBe('Caduca en 1 día');
  });

  it('dice «hoy» cuando queda menos de un día', () => {
    expect(linkDetail(link({ expiresAt: '2026-12-15T20:00:00Z' }), NOW)).toBe('Caduca hoy');
  });

  it('un enlace sin caducidad lo dice', () => {
    expect(linkDetail(link({ expiresAt: null }), NOW)).toBe('No caduca');
  });

  it('un caducado dice cuándo caducó', () => {
    expect(linkDetail(link({ status: 'EXPIRED', expiresAt: '2026-12-10T10:00:00Z' }), NOW)).toContain('Caducó el');
  });

  it('un revocado gana a la caducidad', () => {
    expect(linkDetail(link({ status: 'REVOKED', expiresAt: '2026-12-30T10:00:00Z' }), NOW)).toBe('Revocado: ya no abre');
  });
});

describe('etiquetas', () => {
  it('titula el enlace con su fecha de creación', () => {
    expect(linkTitle(link({}))).toMatch(/^Enlace del 12 dic/);
  });

  it('traduce los estados', () => {
    expect(statusLabel('ACTIVE')).toBe('Activo');
    expect(statusLabel('EXPIRED')).toBe('Caducado');
    expect(statusLabel('REVOKED')).toBe('Revocado');
  });

  it('ofrece las tres caducidades de la API', () => {
    expect(EXPIRY_OPTIONS.map((option) => option.value)).toEqual(['DAYS_7', 'DAYS_30', 'NEVER']);
  });
});

describe('linksNotice', () => {
  it('avisa solo en privado y en público', () => {
    expect(linksNotice('PRIVATE')).toContain('privado');
    expect(linksNotice('PUBLIC')).toContain('público');
    expect(linksNotice('LINK')).toBeNull();
  });
});
