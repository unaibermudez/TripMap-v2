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

/** Con el permiso de un enlace compartido detrás (`?link=…`) si el viaje llegó por él: va en todos los tamaños. */
const UPLOADED = /^(\/media\/[0-9a-f-]{36}\/)large(?=\?|$)/;

/** La miniatura de una foto subida (`/media/<id>/large`); las demás no la tienen. */
export function thumbSrc(src: string): string {
  return src.replace(UPLOADED, '$1thumb');
}

/** Dónde se pinta: la foto de la parada (hoja o panel) o la galería a pantalla completa. */
export type PhotoSlot = 'hero' | 'gallery';

/** Las intermedias que genera la API, por su lado mayor. */
const VARIANTS = [800, 1200];

/** El ancho en CSS del hueco, para que el navegador elija. Sigue a las clases de `StopHero` y `Gallery`. */
function slotSizes(slot: PhotoSlot, width: number, height: number): string {
  // Panel de 408 px desde 1140 y de 360 por debajo, menos sus márgenes.
  if (slot === 'hero') return '(min-width: 1140px) 408px, (min-width: 768px) 360px, calc(100vw - 32px)';
  // En escritorio, entera: ni más ancha que la foto, ni que el hueco, ni que lo que deja su alto.
  const byHeight = `calc((100vh - 300px) * ${(width / height).toFixed(3)})`;
  return `(min-width: 768px) and (min-height: 600px) min(${width}px, calc(100vw - 192px), ${byHeight}), min(100vw, calc(100vh * ${(width / height).toFixed(3)}))`;
}

/**
 * De dónde sale la foto grande. La pintan el visor y la precarga, y tiene que
 * ser la misma petición: si cambia la elección, cambia aquí. Solo las subidas
 * tienen intermedias, y solo las menores que la foto. `src` va el último: al
 * asignarlo ya tienen que estar `sizes` y `srcSet`.
 */
export function photoSource(
  { src, width, height }: Pick<PhotoDoc, 'src' | 'width' | 'height'>,
  slot: PhotoSlot,
): { sizes?: string; srcset?: string; src: string } {
  const longest = Math.max(width, height);
  const smaller = thumbSrc(src) === src ? [] : VARIANTS.filter((max) => max < longest);
  if (smaller.length === 0) return { src: withBase(src) };
  const candidates = smaller.map(
    (max) => `${withBase(src.replace(UPLOADED, `$1w${max}`))} ${Math.round((width * max) / longest)}w`,
  );
  return {
    sizes: slotSizes(slot, width, height),
    srcset: [...candidates, `${withBase(src)} ${width}w`].join(', '),
    src: withBase(src),
  };
}

/** Lo que se dice tras subir fotos desde las propuestas: falta analizarlas. */
export function uploadedSentence(count: number): string {
  return count === 1 ? 'Has subido 1 foto. Ya puedes analizarla.' : `Has subido ${count} fotos. Ya puedes analizarlas.`;
}
