import type { Size } from '@/lib/layout';

/** La geometría de los gestos del visor de fotos del móvil. Los puntos se miden desde el centro de la pantalla. */

export interface Point {
  x: number;
  y: number;
}
export interface Zoom extends Point {
  scale: number;
}
export interface Sample extends Point {
  time: number;
}
export type DragMode = 'pan' | 'page' | 'dismiss' | 'none';

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 4;
/** Por debajo de esto, al soltar, se vuelve a encajar. */
const SNAP_SCALE = 1.05;
/** Lo que se mueve un dedo antes de dejar de ser un toque. */
const SLOP = 8;
const VELOCITY_WINDOW = 100;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** La foto entera en la pantalla (`object-contain`). */
export function fitSize(photo: Size, view: Size): Size {
  const ratio = Math.min(view.width / photo.width, view.height / photo.height);
  return { width: photo.width * ratio, height: photo.height * ratio };
}

/** La foto no se separa de los bordes; en el eje en que cabe, queda centrada. */
export function clampZoom(zoom: Zoom, fit: Size, view: Size): Zoom {
  const maxX = Math.max(0, (fit.width * zoom.scale - view.width) / 2);
  const maxY = Math.max(0, (fit.height * zoom.scale - view.height) / 2);
  return { scale: zoom.scale, x: clamp(zoom.x, -maxX, maxX) || 0, y: clamp(zoom.y, -maxY, maxY) || 0 };
}

/** Lleva `from` al punto `to`, escalando: lo que había bajo `from` queda bajo `to`. */
function scaled(zoom: Zoom, scale: number, from: Point, to: Point): Zoom {
  const ratio = scale / zoom.scale;
  return { scale, x: to.x - (from.x - zoom.x) * ratio, y: to.y - (from.y - zoom.y) * ratio };
}

export interface Pinch extends Point {
  distance: number;
}

export function pinchOf(a: Point, b: Point): Pinch {
  return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Mientras dura el pellizco se deja pasar un poco de los topes; al soltar, `settle`. */
export function pinchZoom(start: Zoom, from: Pinch, to: Pinch): Zoom {
  return scaled(start, clamp((start.scale * to.distance) / from.distance, 0.8, MAX_SCALE + 0.5), from, to);
}

export function settle(zoom: Zoom, fit: Size, view: Size): Zoom {
  if (zoom.scale < SNAP_SCALE) return NO_ZOOM;
  const center = { x: 0, y: 0 };
  const capped = zoom.scale > MAX_SCALE ? scaled(zoom, MAX_SCALE, center, center) : zoom;
  return clampZoom(capped, fit, view);
}

/** Doble toque: encajada, llena la pantalla (al menos 2x) en ese punto; ampliada, vuelve a encajar. */
export function doubleTapZoom(zoom: Zoom, point: Point, fit: Size, view: Size): Zoom {
  if (zoom.scale > 1) return NO_ZOOM;
  const fill = Math.max(2, view.width / fit.width, view.height / fit.height);
  return clampZoom(scaled(zoom, Math.min(MAX_SCALE, fill), point, point), fit, view);
}

/** Qué es un arrastre, o `null` si todavía puede ser un toque. */
export function dragMode(dx: number, dy: number, zoomed: boolean): DragMode | null {
  if (Math.hypot(dx, dy) < SLOP) return null;
  if (zoomed) return 'pan';
  if (Math.abs(dx) > Math.abs(dy)) return 'page';
  return dy > 0 ? 'dismiss' : 'none';
}

/** En px/ms, sobre los últimos 100 ms: un dedo que se para antes de soltar no lleva velocidad. */
export function velocity(samples: readonly Sample[], end: Sample): Point {
  const old = samples.find((sample) => end.time - sample.time < VELOCITY_WINDOW);
  if (old === undefined) return { x: 0, y: 0 };
  const elapsed = Math.max(16, end.time - old.time);
  return { x: (end.x - old.x) / elapsed, y: (end.y - old.y) / elapsed };
}

/** A qué foto lleva soltar un deslizamiento: la anterior, la siguiente o la misma. */
export function pageStep(dx: number, velocityX: number, width: number): -1 | 0 | 1 {
  const flung = Math.abs(velocityX) > 0.3 && Math.sign(velocityX) === Math.sign(dx);
  if (!flung && Math.abs(dx) <= width * 0.3) return 0;
  return dx < 0 ? 1 : -1;
}

export function shouldDismiss(dy: number, velocityY: number): boolean {
  return dy > 120 || (dy > 30 && velocityY > 0.5);
}

export function isDoubleTap(previous: Sample | null, tap: Sample): boolean {
  return previous !== null && tap.time - previous.time < 300 && Math.hypot(tap.x - previous.x, tap.y - previous.y) < 40;
}
