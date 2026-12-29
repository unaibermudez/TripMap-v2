import type { Coords } from '@/lib/schema';

/** La parada en Google Maps, sin calcular una ruta hasta ella. Sin clave. */
export function mapsUrl([lng, lat]: Coords): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
