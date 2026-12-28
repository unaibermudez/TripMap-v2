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

/** "1 / 2" para la primera de dos fotos. */
export function formatPhotoCounter(index: number, total: number): string {
  return `${index + 1} / ${total}`;
}
