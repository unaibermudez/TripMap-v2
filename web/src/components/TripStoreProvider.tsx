import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { readResumeStop, rememberStop } from '@/lib/resume';
import { createTripStore, type TripState, type TripStore } from '@/lib/store';
import type { Trip } from '@/lib/schema';

/** Como función: con el almacenamiento bloqueado, ya leer `localStorage` lanza. */
const browserStorage = () => window.localStorage;

const TripStoreContext = createContext<TripStore | null>(null);

interface TripStoreProviderProps {
  trip: Trip;
  distances: Readonly<Record<string, number>>;
  /**
   * Con qué nombre se guarda en el navegador la última parada vista. Sin él no se
   * guarda: es lo que pasa en los enlaces secretos.
   */
  resumeKey?: string;
  children: ReactNode;
}

/**
 * Crea el store del viaje y lo sirve a todo el visor. Es un store por viaje:
 * para cambiar de viaje hay que remontar el provider (con `key`).
 */
export function TripStoreProvider({ trip, distances, resumeKey, children }: TripStoreProviderProps) {
  // Con portada: sin `?stop=` el visor se abre presentando el viaje.
  const [store] = useState(() =>
    createTripStore(trip, {
      intro: true,
      distances,
      animates: () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      resumeStopId: resumeKey === undefined ? null : readResumeStop(browserStorage, resumeKey),
    }),
  );

  useEffect(() => (resumeKey === undefined ? undefined : rememberStop(store, browserStorage, resumeKey)), [store, resumeKey]);

  return <TripStoreContext.Provider value={store}>{children}</TripStoreContext.Provider>;
}

/** El store del viaje, para leer su estado en el momento (`getState`) o llamar a sus acciones. */
export function useTripStoreApi(): TripStore {
  const store = useContext(TripStoreContext);
  if (store === null) throw new Error('Falta un <TripStoreProvider> sobre este componente.');
  return store;
}

/** Lee un trozo del estado y re-renderiza cuando cambia. */
export function useTripStore<T>(selector: (state: TripState) => T): T {
  return useStore(useTripStoreApi(), selector);
}
