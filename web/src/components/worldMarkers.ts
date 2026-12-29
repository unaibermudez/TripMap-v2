import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import type { PublicTrip } from '@/lib/publicTrips';
import { decodeSize, fitTitle, MARKER, markerLayout, squareCrop } from '@/lib/worldMap';

/** Los iconos se dibujan al doble, para pantallas densas. */
export const MARKER_PIXEL_RATIO = 2;

const FONT = "600 14px 'Schibsted Grotesk', sans-serif";
/** El círculo más grande, sin el borde, en píxeles del icono. */
const PHOTO_SIDE = (MARKER.single - 6) * MARKER_PIXEL_RATIO;

/**
 * La miniatura decodificada ya a su tamaño: `createImageBitmap` con un `Blob` lo hace fuera del hilo
 * principal. `null` si el viaje no tiene foto o no llega.
 */
export async function loadMarkerPhoto({ coverSrc, coverWidth, coverHeight }: PublicTrip): Promise<ImageBitmap | null> {
  if (coverSrc === null) return null;
  try {
    const response = await fetch(withBase(thumbSrc(coverSrc)));
    if (!response.ok) return null;
    return await createImageBitmap(await response.blob(), { ...decodeSize(coverWidth, coverHeight, PHOTO_SIDE), resizeQuality: 'medium' });
  } catch {
    return null;
  }
}

/** La fuente del rótulo, antes de medirlo. */
export const loadMarkerFont = (): Promise<unknown> => document.fonts.load(FONT).catch(() => undefined);

export interface MarkerTrip {
  trip: PublicTrip;
  /** `undefined` mientras se carga. */
  photo: ImageBitmap | null | undefined;
}

/**
 * El icono de un viaje (foto redonda y título) o de un grupo (hasta tres fotos y cuántos son). El
 * tamaño no depende de las fotos: al llegar, se cambia la imagen sin recolocar nada.
 */
export function drawMarker(shown: readonly MarkerTrip[], count: number, selected: boolean): ImageData | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  context.font = FONT;
  const measure = (text: string): number => context.measureText(text).width;
  const text = count > 1 ? `${count} viajes` : fitTitle(shown[0]?.trip.title ?? '', MARKER.maxTitle, measure);
  const { width, diameter, centers } = markerLayout(count, measure(text));
  canvas.width = width * MARKER_PIXEL_RATIO;
  canvas.height = MARKER.height * MARKER_PIXEL_RATIO;
  context.scale(MARKER_PIXEL_RATIO, MARKER_PIXEL_RATIO);

  const y = MARKER.centerY;
  const circle = (x: number, radius: number): void => {
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
  };
  centers.forEach((x, i) => {
    context.save();
    context.shadowColor = 'rgb(0 0 0 / 0.55)';
    context.shadowBlur = 9;
    context.shadowOffsetY = 2;
    circle(x, diameter / 2);
    context.fillStyle = selected ? '#8ecbff' : '#fff';
    context.fill();
    context.restore();
    const radius = diameter / 2 - 3;
    context.save();
    circle(x, radius);
    context.clip();
    const marker = shown[i];
    if (marker?.photo) {
      const { x: sx, y: sy, side } = squareCrop(marker.photo.width, marker.photo.height, marker.trip.coverFocus);
      context.drawImage(marker.photo, sx, sy, side, side, x - radius, y - radius, radius * 2, radius * 2);
    } else {
      // Sin foto (o mientras llega): un punto sobre el fondo oscuro.
      context.fillStyle = '#1c262b';
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      circle(x, radius / 3);
      context.fillStyle = '#8ecbff';
      context.fill();
    }
    context.restore();
  });

  context.font = FONT;
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.lineWidth = 3.5;
  context.strokeStyle = 'rgb(5 10 13 / 0.85)';
  context.strokeText(text, width / 2, 78);
  context.fillStyle = '#fff';
  context.fillText(text, width / 2, 78);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
