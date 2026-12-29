import { describe, expect, it, vi } from 'vitest';
import { shareLink, shareUrl } from '@/lib/share';

describe('shareUrl', () => {
  it('lleva solo el viaje y la parada', () => {
    expect(shareUrl('https://x.dev', 'islandia-2026', 'gullfoss')).toBe('https://x.dev/t/islandia-2026?stop=gullfoss');
    expect(shareUrl('https://x.dev', 'islandia-2026')).toBe('https://x.dev/t/islandia-2026');
  });

  it('codifica lo que no puede ir tal cual', () => {
    expect(shareUrl('https://x.dev', 'a/b', 'c&d=1')).toBe('https://x.dev/t/a%2Fb?stop=c%26d%3D1');
  });
});

describe('shareLink', () => {
  const data = { title: 'Gullfoss', url: 'https://x.dev/t/a?stop=b' };
  const clipboard = () => ({ writeText: vi.fn(() => Promise.resolve()) });
  const rejects = (name: string) => () => Promise.reject(new DOMException('no', name));

  it('usa el diálogo del sistema si lo hay, sin copiar', async () => {
    const target = { share: vi.fn(() => Promise.resolve()), clipboard: clipboard() };
    await expect(shareLink(target, data)).resolves.toBe('shared');
    expect(target.share).toHaveBeenCalledWith(data);
    expect(target.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('cancelar no es un error ni copia', async () => {
    const target = { share: rejects('AbortError'), clipboard: clipboard() };
    await expect(shareLink(target, data)).resolves.toBe('cancelled');
    expect(target.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('un segundo toque con el diálogo abierto no copia', async () => {
    const target = { share: rejects('InvalidStateError'), clipboard: clipboard() };
    await expect(shareLink(target, data)).resolves.toBe('cancelled');
    expect(target.clipboard.writeText).not.toHaveBeenCalled();
  });

  it.each([
    ['no hay diálogo', {}],
    ['el diálogo falla', { share: rejects('NotAllowedError') }],
    ['el diálogo no admite el enlace', { share: () => Promise.resolve(), canShare: () => false }],
  ])('si %s, copia el enlace', async (_, share) => {
    const target = { ...share, clipboard: clipboard() };
    await expect(shareLink(target, data)).resolves.toBe('copied');
    expect(target.clipboard.writeText).toHaveBeenCalledWith(data.url);
  });

  it('sin portapapeles, o si no deja, falla', async () => {
    await expect(shareLink({}, data)).resolves.toBe('failed');
    await expect(shareLink({ clipboard: { writeText: rejects('NotAllowedError') } }, data)).resolves.toBe('failed');
  });
});
