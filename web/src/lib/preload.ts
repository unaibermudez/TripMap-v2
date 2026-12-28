import type { Photo } from '@/lib/schema';
import type { TripState } from '@/lib/store';

/** Lo que se lee de `navigator.connection`; Safari y Firefox no lo tienen. */
export interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * Con ahorro de datos o en una red 2g no se adelanta ninguna foto. En `3g` sí:
 * Chrome llama así a una 4G lenta, donde más se nota.
 */
export function savesData(connection: Connection | undefined): boolean {
  if (connection === undefined) return false;
  return connection.saveData === true || ['slow-2g', '2g'].includes(connection.effectiveType ?? '');
}

/**
 * La única foto que merece la pena pedir por adelantado, en el sentido del
 * último paso: en la galería, la vecina de la parada; fuera de ella, la primera
 * de la parada vecina, que es la que enseña «Siguiente».
 */
export function photoToPreload(
  state: Pick<TripState, 'trip' | 'currentStopIndex' | 'photoIndex' | 'isGalleryOpen' | 'stopStep' | 'photoStep'>,
): Photo | null {
  const { trip, currentStopIndex, photoIndex, isGalleryOpen, stopStep, photoStep } = state;
  const photo = isGalleryOpen
    ? trip.stops[currentStopIndex]?.photos[photoIndex + photoStep]
    : trip.stops[currentStopIndex + stopStep]?.photos[0];
  return photo ?? null;
}
