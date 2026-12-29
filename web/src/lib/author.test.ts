import { describe, expect, it } from 'vitest';
import { authorName, authorOf, initials } from '@/lib/author';

describe('authorName', () => {
  it('prefiere el nombre visible y, sin él, el usuario', () => {
    expect(authorName({ authorDisplayName: 'Ana Pérez', authorUsername: 'ana' })).toBe('Ana Pérez');
    expect(authorName({ authorDisplayName: null, authorUsername: 'ana' })).toBe('ana');
  });

  it('sin campos, nulos o en blanco, no hay autor', () => {
    expect(authorName({})).toBeUndefined();
    expect(authorName({ authorDisplayName: null, authorUsername: null })).toBeUndefined();
    expect(authorName({ authorDisplayName: '  ' })).toBeUndefined();
  });
});

describe('initials', () => {
  it('toma las dos primeras palabras', () => {
    expect(initials('unai bermúdez osaba')).toBe('UB');
    expect(initials('  ana  ')).toBe('A');
    expect(initials('ñandú 🌍 viajero')).toBe('Ñ🌍');
  });
});

describe('authorOf', () => {
  it('lleva el usuario para enlazar y, sin nombre que enseñar, nada', () => {
    expect(authorOf({ authorDisplayName: 'Ana', authorUsername: 'ana' })).toEqual({ name: 'Ana', username: 'ana' });
    expect(authorOf({ authorDisplayName: null, authorUsername: null })).toBeUndefined();
  });
});
