/**
 * La última parada vista de cada viaje, solo en este navegador: para ofrecer
 * «Seguir en…» desde la portada. Sin almacenamiento, o lleno, no pasa nada.
 */
import type { TripState, TripStore } from '@/lib/store';

const PREFIX = 'tripmap_stop:';

/** Se pide cada vez: con el almacenamiento bloqueado, ya obtenerlo lanza. */
export type StorageSource = () => Pick<Storage, 'getItem' | 'setItem'>;

export function readResumeStop(storage: StorageSource, key: string): string | null {
  try {
    return storage().getItem(PREFIX + key);
  } catch {
    return null;
  }
}

/** Guarda cada parada que se ve; la portada no cuenta, ni salir de ella sin elegir. Devuelve cómo dejar de hacerlo. */
export function rememberStop(store: TripStore, storage: StorageSource, key: string): () => void {
  const save = ({ isIntro, isStopUnpicked, trip, currentStopIndex, resumeStopId }: TripState) => {
    const id = trip.stops[currentStopIndex]?.id;
    if (isIntro || isStopUnpicked || id === undefined || id === resumeStopId) return;
    store.setState({ resumeStopId: id });
    try {
      storage().setItem(PREFIX + key, id);
    } catch {
      // Bloqueado o sin sitio: se sigue ofreciendo en esta visita.
    }
  };
  save(store.getState());
  return store.subscribe(save);
}
