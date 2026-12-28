import { describe, expect, it } from 'vitest';
import { readCopyIntent, withCopyIntent } from '@/lib/intent';

describe('intención de copiar en la URL', () => {
  it('se escribe y se lee conservando lo demás', () => {
    const search = withCopyIntent('?stop=a', { slug: 'dolomitas', startDate: '2027-06-12' });
    expect(search).toBe('?stop=a&copiar=dolomitas&desde=2027-06-12');
    expect(readCopyIntent(search)).toEqual({ slug: 'dolomitas', startDate: '2027-06-12' });
    expect(withCopyIntent(search, null)).toBe('?stop=a');
  });

  it('una fecha que no existe se queda vacía', () => {
    expect(readCopyIntent('?copiar=x&desde=2027-02-30')).toEqual({ slug: 'x', startDate: '' });
    expect(withCopyIntent('', { slug: 'x', startDate: '' })).toBe('?copiar=x');
  });

  it('sin viaje no hay intención', () => {
    expect(readCopyIntent('')).toBeNull();
    expect(readCopyIntent('?copiar=&desde=2027-06-12')).toBeNull();
  });
});
