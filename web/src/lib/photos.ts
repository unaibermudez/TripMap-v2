import type { components } from '@/api/schema';
import { withBase } from '@/lib/assets';
import type { Direction } from '@/lib/editor';

export type PhotoDoc = components['schemas']['PhotoDoc'];

/** Lo que admite la API (JPEG y PNG, hasta 15 MB) y las fotos que cabe en una parada. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png'] as const;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTOS_PER_STOP = 50;

/** Por qué no se sube este fichero; `null` si vale. Antes de gastar la subida. */
export function fileProblem(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return `«${file.name}» no es JPEG ni PNG.`;
  if (file.size > MAX_PHOTO_BYTES) return `«${file.name}» pasa de 15 MB.`;
  return null;
}

export function addPhoto(photos: readonly PhotoDoc[], uploaded: { src: string; width: number; height: number }): PhotoDoc[] {
  return [...photos, { src: uploaded.src, caption: null, date: null, focus: null, width: uploaded.width, height: uploaded.height }];
}

export function movePhoto(photos: readonly PhotoDoc[], index: number, direction: Direction): PhotoDoc[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  const moved = photos[index];
  const other = photos[target];
  if (moved === undefined || other === undefined) return [...photos];
  const next = [...photos];
  next[index] = other;
  next[target] = moved;
  return next;
}

export function removePhoto(photos: readonly PhotoDoc[], index: number): PhotoDoc[] {
  return photos.filter((_, i) => i !== index);
}

/** El pie vacío es «sin pie»: el servidor rechaza una cadena vacía. */
export function setCaption(photos: readonly PhotoDoc[], index: number, caption: string): PhotoDoc[] {
  return photos.map((photo, i) => (i === index ? { ...photo, caption: caption.trim() === '' ? null : caption } : photo));
}

/** La miniatura de una foto subida (`/media/<id>/large`); las demás no la tienen. */
export function thumbSrc(src: string): string {
  return /^\/media\/[0-9a-f-]{36}\/large$/.test(src) ? src.replace(/\/large$/, '/thumb') : src;
}

/**
 * De dónde sale la foto grande. La pintan el visor y la precarga, y tiene que
 * ser la misma petición: si cambia la elección (`srcset`), cambia aquí.
 */
export function photoSource(src: string): { src: string } {
  return { src: withBase(src) };
}
