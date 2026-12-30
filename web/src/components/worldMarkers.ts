import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import type { PublicTrip } from '@/lib/publicTrips';
import { decodeSize, MARKER, markerLayout, squareCrop, wrapTitle } from '@/lib/worldMap';

/** Los iconos se dibujan al doble, para pantallas densas. */
export const MARKER_PIXEL_RATIO = 2;

const FONT = "600 14px 'Schibsted Grotesk', sans-serif";
/** El círculo más grande, sin el borde, en píxeles del icono. */
const PHOTO_SIDE = (MARKER.single - 6) * MARKER_PIXEL_RATIO;

/**
 * La miniatura decodificada ya a su tamaño: `createImageBitmap` con un `Blob` lo hace fuera del hilo
 * principal. `null` si el viaje no tiene foto o no llega.
 */
export async function loadMarkerPhoto({ coverSrc, coverWidth, coverHeight }: PublicTrip, signal: AbortSignal): Promise<ImageBitmap | null> {
  if (coverSrc === null) return null;
  try {
    const response = await fetch(withBase(thumbSrc(coverSrc)), { signal });
    if (!response.ok) return null;
    const photo = await createImageBitmap(await response.blob(), { ...decodeSize(coverWidth, coverHeight, PHOTO_SIDE), resizeQuality: 'medium' });
    // El mapa se ha ido mientras se decodificaba: ya no la va a cerrar nadie más.
    if (!signal.aborted) return photo;
    photo.close();
    return null;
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

/** Un lienzo de `width`×`height` píxeles de pantalla, ya escalado. */
function canvasOf(width: number, height: number): CanvasRenderingContext2D | null {
  const canvas = document.createElement('canvas');
  canvas.width = width * MARKER_PIXEL_RATIO;
  canvas.height = height * MARKER_PIXEL_RATIO;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context?.scale(MARKER_PIXEL_RATIO, MARKER_PIXEL_RATIO);
  return context;
}

const pixels = (context: CanvasRenderingContext2D): ImageData => context.getImageData(0, 0, context.canvas.width, context.canvas.height);

/**
 * Las fotos de un viaje (un círculo) o de un grupo (hasta tres). El tamaño no depende de que hayan
 * llegado: al hacerlo, se cambia la imagen sin recolocar nada.
 */
export function drawPhotos(shown: readonly MarkerTrip[], count: number, selected: boolean): ImageData | null {
  const { width, diameter, centers } = markerLayout(count);
  const context = canvasOf(width, MARKER.centerY * 2);
  if (context === null) return null;
  const y = MARKER.centerY;
  const circle = (x: number, radius: number): void => {
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
  };
  centers.forEach((x, i) => {
    context.save();
    context.shadowColor = 'rgb(0 0 0 / 0.55)';
    context.shadowBlur = 6;
    context.shadowOffsetY = 1;
    circle(x, diameter / 2);
    context.fillStyle = selected ? '#a5d0f5' : '#fff';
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
      context.fillStyle = '#282420';
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      circle(x, radius / 3);
      context.fillStyle = '#a5d0f5';
      context.fill();
    }
    context.restore();
  });
  return pixels(context);
}

/** El rótulo, en una imagen aparte para que el mapa lo esconda si fuera a tapar otra foto u otro rótulo. */
export function drawTitle(title: string, count: number): ImageData | null {
  const measurer = canvasOf(1, 1);
  if (measurer === null) return null;
  measurer.font = FONT;
  const measure = (text: string): number => measurer.measureText(text).width;
  const lines = count > 1 ? [`${count} viajes`] : wrapTitle(title, MARKER.maxTitle, measure);
  const width = Math.ceil(Math.max(...lines.map(measure))) + 6;
  const context = canvasOf(width, lines.length * MARKER.titleLine + 2);
  if (context === null) return null;
  context.font = FONT;
  context.textAlign = 'center';
  context.lineJoin = 'round';
  context.lineWidth = 3.5;
  context.strokeStyle = 'rgb(12 10 8 / 0.85)';
  context.fillStyle = '#fff';
  lines.forEach((line, i) => {
    const baseline = (i + 1) * MARKER.titleLine - 3;
    context.strokeText(line, width / 2, baseline);
    context.fillText(line, width / 2, baseline);
  });
  return pixels(context);
}
