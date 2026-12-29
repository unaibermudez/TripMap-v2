import type { Coords } from '@/lib/schema';

/** La ruta hasta la parada en Google Maps, desde donde esté quien lo abre. Sin clave. */
export function directionsUrl([lng, lat]: Coords): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
