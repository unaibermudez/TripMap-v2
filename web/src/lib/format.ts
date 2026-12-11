import type { Coords } from '@/lib/schema';

function degrees(value: number): string {
  return `${Math.abs(value).toFixed(2).replace('.', ',')}°`;
}

/** "64,27° N · 21,12° O": latitud primero, como se leen en un mapa. */
export function formatCoords([lng, lat]: Coords): string {
  const ns = lat < 0 ? 'S' : 'N';
  const eo = lng < 0 ? 'O' : 'E';
  return `${degrees(lat)} ${ns} · ${degrees(lng)} ${eo}`;
}

/**
 * "04 / 09" para el índice 3 de 9. Con ceros delante, para que el ancho no
 * baile al pasar de una parada a otra.
 */
export function formatIndex(index: number, total: number): string {
  const width = Math.max(2, String(total).length);
  const pad = (value: number) => String(value).padStart(width, '0');
  return `${pad(index + 1)} / ${pad(total)}`;
}

/** "1 / 2" para la primera de dos fotos. */
export function formatPhotoCounter(index: number, total: number): string {
  return `${index + 1} / ${total}`;
}
