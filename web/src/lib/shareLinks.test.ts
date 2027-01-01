import { describe, expect, it, vi } from 'vitest';
import { EXPIRY_OPTIONS, linkDetail, linkTitle, linksNotice, shareUrl, statusLabel, type ShareLink, audienceSentence, createLinkKeeper, reopeningNotice } from '@/lib/shareLinks';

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
    expect(linksNotice('PRIVATE', false)).toContain('privado');
    expect(linksNotice('PUBLIC', false)).toContain('público');
    expect(linksNotice('LINK', false)).toBeNull();
  });
  it('en uno retirado no propone crear un enlace', () => {
    expect(linksNotice('PRIVATE', true)).toBe('Mientras el viaje sea privado, ningún enlace abre.');
  });
});

describe('audienceSentence', () => {
  it('dice la verdad según la visibilidad', () => {
    expect(audienceSentence('PUBLIC')).toBe('Cualquiera puede verlo.');
    expect(audienceSentence('PRIVATE')).toBe('Quien tenga el enlace podrá ver el viaje. No saldrá en el catálogo.');
    expect(audienceSentence('LINK')).toBe(audienceSentence('PRIVATE'));
  });
});

describe('reopeningNotice', () => {
  it('avisa solo con el viaje privado y algún enlace activo', () => {
    expect(reopeningNotice('PRIVATE', [link({ status: 'REVOKED' }), link({})])).toBe('También volverán a funcionar los enlaces que ya creaste.');
    expect(reopeningNotice('PRIVATE', [link({ status: 'REVOKED' }), link({ status: 'EXPIRED' })])).toBeNull();
    expect(reopeningNotice('PRIVATE', [])).toBeNull();
    expect(reopeningNotice('LINK', [link({})])).toBeNull();
  });

  it('sin poder leer la lista, lo dice con cautela', () => {
    expect(reopeningNotice('PRIVATE', null)).toBe('Si ya habías creado enlaces, también volverán a funcionar.');
    expect(reopeningNotice('PUBLIC', null)).toBeNull();
  });
});

describe('createLinkKeeper', () => {
  const link = { id: 'l1', token: 'abc' };

  it('crea una sola vez, también con dos peticiones a la vez', async () => {
    const keeper = createLinkKeeper();
    const create = vi.fn(() => Promise.resolve(link));
    await expect(Promise.all([keeper.get(create), keeper.get(create)])).resolves.toEqual([link, link]);
    await expect(keeper.get(create)).resolves.toEqual(link);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('si no se ha podido crear, la siguiente lo vuelve a intentar', async () => {
    const keeper = createLinkKeeper();
    await expect(keeper.get(() => Promise.resolve(null))).resolves.toBeNull();
    await expect(keeper.get(() => Promise.resolve(link))).resolves.toEqual(link);
  });

  it('olvida el revocado o caducado, y no lo que la lista no trae', async () => {
    const keeper = createLinkKeeper();
    const create = vi.fn(() => Promise.resolve(link));
    await keeper.get(create);
    keeper.reconcile([{ id: 'otro', status: 'REVOKED' }]);
    keeper.reconcile([{ id: 'l1', status: 'ACTIVE' }]);
    keeper.forget('otro');
    await keeper.get(create);
    expect(create).toHaveBeenCalledTimes(1);

    keeper.reconcile([{ id: 'l1', status: 'REVOKED' }]);
    await keeper.get(create);
    keeper.forget('l1');
    await keeper.get(create);
    expect(create).toHaveBeenCalledTimes(3);
  });
});
