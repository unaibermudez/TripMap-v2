import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { createTripStore, type TripState, type TripStore } from '@/lib/store';
import type { Trip } from '@/lib/schema';

const TripStoreContext = createContext<TripStore | null>(null);

interface TripStoreProviderProps {
  trip: Trip;
  children: ReactNode;
}

/**
 * Crea el store del viaje y lo sirve a todo el visor. Es un store por viaje:
 * para cambiar de viaje hay que remontar el provider (con `key`).
 */
export function TripStoreProvider({ trip, children }: TripStoreProviderProps) {
  // Con portada: sin `?stop=` el visor se abre presentando el viaje.
  const [store] = useState(() => createTripStore(trip, { intro: true }));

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
