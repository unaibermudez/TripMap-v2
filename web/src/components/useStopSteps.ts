import { stepTargets } from '@/lib/panelText';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * «Anterior» y «Siguiente» desde la parada activa, para la tarjeta, la hoja y el
 * carrusel. Sin parada anterior, «Anterior» lleva a la portada si la hay; si
 * no, no existe (`null`). En la última, lo siguiente es el final, con el viaje entero.
 */
export function useStopSteps() {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const hasIntro = useTripStore((state) => state.hasIntro);
  const { previous, next } = stepTargets(trip, currentStopIndex);

  const back = previous.exists
    ? { label: `Anterior: ${previous.name}`, run: () => tripStore.getState().prev() }
    : hasIntro
      ? { label: 'Volver a la portada', run: () => tripStore.getState().showIntro() }
      : null;

  return {
    back,
    next: next.exists ? { name: next.name, run: () => tripStore.getState().next() } : null,
    showWholeTrip: () => tripStore.getState().showEnding(),
  };
}
