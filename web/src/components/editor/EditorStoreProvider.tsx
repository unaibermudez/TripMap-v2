import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Leg } from '@/lib/distances';
import type { ItineraryDocument } from '@/lib/editor';
import type { TripDetails } from '@/lib/tripPatch';
import { createEditorStore, type EditorServices, type EditorState, type EditorStore } from '@/lib/editorStore';

const EditorStoreContext = createContext<EditorStore | null>(null);

interface EditorStoreProviderProps {
  document: ItineraryDocument;
  /** ETag con el que se leyó `document`. */
  version: string;
  /** Tramos por carretera del viaje guardado, si se han podido leer. */
  legs?: Readonly<Record<string, Leg>>;
  /** Los datos del viaje leídos con el itinerario: el formulario y el guardado parten de ellos. */
  trip: TripDetails;
  /** El acceso al servidor con el que se guarda. */
  services: EditorServices;
  children: ReactNode;
}

/**
 * Crea el store del editor a partir del itinerario leído. Como el del visor,
 * es uno por viaje: para cambiar de viaje hay que remontarlo (con `key`).
 */
export function EditorStoreProvider({ document, version, legs, trip, services, children }: EditorStoreProviderProps) {
  const [store] = useState(() => createEditorStore(document, version, undefined, legs, trip, services));
  // El guardado automático vive en el store: aquí solo se dice cuándo se abre y se cierra el editor.
  useEffect(() => store.getState().connect(), [store]);
  return <EditorStoreContext.Provider value={store}>{children}</EditorStoreContext.Provider>;
}

/** El store del editor, para leer su estado en el momento (`getState`) o llamar a sus acciones. */
export function useEditorStoreApi(): EditorStore {
  const store = useContext(EditorStoreContext);
  if (store === null) throw new Error('Falta un <EditorStoreProvider> sobre este componente.');
  return store;
}

/** Lee un trozo del estado del editor y re-renderiza cuando cambia. */
export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorStoreApi(), selector);
}
