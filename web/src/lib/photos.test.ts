import { describe, expect, it } from 'vitest';
import { addPhoto, fileProblem, movePhoto, removePhoto, setCaption, thumbSrc, type PhotoDoc } from '@/lib/photos';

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
    expect(thumbSrc('/photos/islandia/a.jpg')).toBe('/photos/islandia/a.jpg');
    expect(thumbSrc('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });
});
