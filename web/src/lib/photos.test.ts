import { describe, expect, it } from 'vitest';
import { addPhoto, fileProblem, movePhoto, photoSource, removePhoto, setCaption, thumbSrc, type PhotoDoc, uploadedSentence } from '@/lib/photos';

const photo = (src: string): PhotoDoc => ({ src, caption: null, date: null, focus: null, width: 10, height: 10 });

describe('fileProblem', () => {
  it('admite JPEG y PNG pequeños', () => {
    expect(fileProblem({ name: 'a.jpg', type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'a.png', type: 'image/png', size: 1000 })).toBeNull();
  });

  it('rechaza otros tipos y los pasados de tamaño, con el nombre', () => {
    expect(fileProblem({ name: 'a.heic', type: 'image/heic', size: 1000 })).toBe('«a.heic» no es JPEG ni PNG.');
    expect(fileProblem({ name: 'b.jpg', type: 'image/jpeg', size: 16 * 1024 * 1024 })).toBe('«b.jpg» pasa de 15 MB.');
  });
});

describe('las fotos de una parada', () => {
  it('añade al final, sin pie', () => {
    expect(addPhoto([photo('/a')], { src: '/media/x/large', width: 4, height: 3 })).toEqual([
      photo('/a'),
      { src: '/media/x/large', caption: null, date: null, focus: null, width: 4, height: 3 },
    ]);
  });

  it('mueve una foto y no se sale por los extremos', () => {
    const photos = [photo('/a'), photo('/b'), photo('/c')];
    expect(movePhoto(photos, 1, 'up').map((p) => p.src)).toEqual(['/b', '/a', '/c']);
    expect(movePhoto(photos, 1, 'down').map((p) => p.src)).toEqual(['/a', '/c', '/b']);
    expect(movePhoto(photos, 0, 'up')).toEqual(photos);
    expect(movePhoto(photos, 2, 'down')).toEqual(photos);
  });

  it('quita una foto', () => {
    expect(removePhoto([photo('/a'), photo('/b')], 0).map((p) => p.src)).toEqual(['/b']);
  });

  it('pone el pie y, vacío, lo quita', () => {
    expect(setCaption([photo('/a')], 0, 'Un glaciar')[0]?.caption).toBe('Un glaciar');
    expect(setCaption([photo('/a')], 0, '   ')[0]?.caption).toBeNull();
  });
});

describe('thumbSrc', () => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

  it('da la miniatura de una foto subida y deja las demás como están', () => {
    expect(thumbSrc(`/media/${id}/large`)).toBe(`/media/${id}/thumb`);
    expect(thumbSrc(`/media/${id}/large?link=a.b`)).toBe(`/media/${id}/thumb?link=a.b`);
    expect(thumbSrc('/photos/islandia/a.jpg')).toBe('/photos/islandia/a.jpg');
    expect(thumbSrc('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });
});

describe('photoSource', () => {
  const id = '/media/00000000-0000-4000-8000-000000000001';
  const source = (width: number, height: number) => photoSource({ src: `${id}/large`, width, height }, 'hero');

  it('lleva el permiso de un enlace compartido a todos los tamaños', () => {
    expect(photoSource({ src: `${id}/large?link=a.b`, width: 2048, height: 1536 }, 'hero').srcset).toBe(
      `${id}/w800?link=a.b 800w, ${id}/w1200?link=a.b 1200w, ${id}/large?link=a.b 2048w`,
    );
  });

  it('ofrece las intermedias con su ancho real, también en vertical, y `src` al final', () => {
    expect(source(2048, 1536).srcset).toBe(`${id}/w800 800w, ${id}/w1200 1200w, ${id}/large 2048w`);
    expect(source(1536, 2048).srcset).toBe(`${id}/w800 600w, ${id}/w1200 900w, ${id}/large 1536w`);
    expect(Object.keys(source(2048, 1536))).toEqual(['sizes', 'srcset', 'src']);
  });

  it('no ofrece las que no existen porque la foto no es mayor', () => {
    expect(source(1200, 900).srcset).toBe(`${id}/w800 800w, ${id}/large 1200w`);
    expect(source(800, 600)).toEqual({ src: `${id}/large` });
    expect(photoSource({ src: 'https://example.com/a.jpg', width: 4000, height: 3000 }, 'hero')).toEqual({
      src: 'https://example.com/a.jpg',
    });
  });

  it('el hueco de la galería depende de la foto', () => {
    const { sizes } = photoSource({ src: `${id}/large`, width: 1536, height: 2048 }, 'gallery');
    expect(sizes).toContain('min(1536px, calc(100vw - 192px), calc((100vh - 300px) * 0.750))');
  });
});

describe('uploadedSentence', () => {
  it('concuerda en singular y en plural', () => {
    expect(uploadedSentence(1)).toBe('Has subido 1 foto. Ya puedes analizarla.');
    expect(uploadedSentence(3)).toBe('Has subido 3 fotos. Ya puedes analizarlas.');
  });
});
