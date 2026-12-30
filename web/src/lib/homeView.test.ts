import { afterEach, describe, expect, it, vi } from 'vitest';
import { asksForList, readView, saveView, withoutOldFilter } from '@/lib/homeView';

afterEach(() => vi.unstubAllGlobals());

function storage(): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
}

describe('readView', () => {
  it('es el mapa la primera vez y después lo último que se eligió', () => {
    vi.stubGlobal('localStorage', storage());
    expect(readView()).toBe('map');
    saveView('list');
    expect(readView()).toBe('list');
  });

  it('no se rompe sin almacenamiento', () => {
    const fail = () => {
      throw new Error('bloqueado');
    };
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
    expect(() => saveView('list')).not.toThrow();
    expect(readView()).toBe('list');
  });
});

describe('asksForList', () => {
  it('lo piden #catalogo y el filtro', () => {
    expect(asksForList('', '#catalogo')).toBe(true);
    expect(asksForList('?tipo=hechos', '')).toBe(true);
    expect(asksForList('?copiar=a', '')).toBe(false);
  });
});

describe('withoutOldFilter', () => {
  it('quita el filtro por tipo y conserva lo demás', () => {
    expect(withoutOldFilter('?tipo=hechos')).toBe('');
    expect(withoutOldFilter('?tipo=hechos&copiar=a')).toBe('?copiar=a');
  });
});
