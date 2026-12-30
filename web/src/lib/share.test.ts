import { describe, expect, it, vi } from 'vitest';
import { copyWhenReady, profileUrl, shareLink, shareUrl } from '@/lib/share';

describe('shareUrl', () => {
  it('lleva solo el viaje y la parada', () => {
    expect(shareUrl('https://x.dev', 'islandia-2026', 'gullfoss')).toBe('https://x.dev/t/islandia-2026?stop=gullfoss');
    expect(shareUrl('https://x.dev', 'islandia-2026')).toBe('https://x.dev/t/islandia-2026');
  });

  it('codifica lo que no puede ir tal cual', () => {
    expect(shareUrl('https://x.dev', 'a/b', 'c&d=1')).toBe('https://x.dev/t/a%2Fb?stop=c%26d%3D1');
  });
});

describe('profileUrl', () => {
  it('lleva solo el usuario, codificado', () => {
    expect(profileUrl('https://x.dev', 'ana-1')).toBe('https://x.dev/u/ana-1');
    expect(profileUrl('https://x.dev', 'a/b?c')).toBe('https://x.dev/u/a%2Fb%3Fc');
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

describe('copyWhenReady', () => {
  class Item {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  }
  const Ctor = Item as unknown as typeof ClipboardItem;
  const url = 'https://x.dev/s/abc';
  const refuse = () => Promise.reject(new DOMException('no', 'NotAllowedError'));

  it('pide la copia antes de tener la dirección', async () => {
    let text = '';
    let resolve: (value: string) => void = () => undefined;
    const write = vi.fn(async ([item]: ClipboardItem[]) => {
      const blob = await (item as unknown as Item).data['text/plain'];
      text = (await blob?.text()) ?? '';
    });
    const writeText = vi.fn(() => Promise.resolve());
    const result = copyWhenReady({ clipboard: { write, writeText } }, new Promise<string>((done) => (resolve = done)), Ctor);
    expect(write).toHaveBeenCalledTimes(1);
    resolve(url);
    await expect(result).resolves.toEqual({ kind: 'copied', url });
    expect(text).toBe(url);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('sin ClipboardItem usa writeText', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    await expect(copyWhenReady({ clipboard: { writeText } }, Promise.resolve(url), undefined)).resolves.toEqual({ kind: 'copied', url });
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('si el navegador no deja, la dirección queda para copiarla a mano', async () => {
    await expect(copyWhenReady({ clipboard: { write: refuse, writeText: refuse } }, Promise.resolve(url), Ctor)).resolves.toEqual({ kind: 'manual', url });
    await expect(copyWhenReady({}, Promise.resolve(url), Ctor)).resolves.toEqual({ kind: 'manual', url });
  });

  it('sin dirección no hay nada que copiar', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    await expect(copyWhenReady({ clipboard: { write: refuse, writeText } }, Promise.resolve(null), Ctor)).resolves.toEqual({ kind: 'nothing' });
    expect(writeText).not.toHaveBeenCalled();
  });
});
