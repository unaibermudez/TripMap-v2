import { useEffect } from 'react';
import { useTripStoreApi } from '@/components/TripStoreProvider';
import type { TripState } from '@/lib/store';

/**
 * Cuando cambia lo que hay en pantalla (`viewOf`), por un botón, una tecla o
 * «atrás», el foco no puede caer al `body`: si lo que lo tenía se ha ido, pasa a
 * `targetOf`. Se mira quién lo tiene antes de que React repinte. Las dos
 * funciones tienen que ser estables.
 */
export function useKeepFocus(viewOf: (state: TripState) => string, targetOf: (state: TripState) => string): void {
  const tripStore = useTripStoreApi();

  useEffect(
    () =>
      tripStore.subscribe((state, previous) => {
        if (viewOf(state) === viewOf(previous)) return;
        if (document.activeElement === null || document.activeElement === document.body) return;
        requestAnimationFrame(() => {
          const active = document.activeElement;
          if (active !== null && active !== document.body && active.checkVisibility({ visibilityProperty: true })) return;
          document.getElementById(targetOf(tripStore.getState()))?.focus({ preventScroll: true });
        });
      }),
    [tripStore, viewOf, targetOf],
  );
}
