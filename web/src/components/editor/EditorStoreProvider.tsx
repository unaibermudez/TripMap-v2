import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Leg } from '@/lib/distances';
import type { ItineraryDocument } from '@/lib/editor';
import { createEditorStore, type EditorState, type EditorStore } from '@/lib/editorStore';

const EditorStoreContext = createContext<EditorStore | null>(null);

interface EditorStoreProviderProps {
  document: ItineraryDocument;
  /** ETag con el que se leyó `document`. */
  version: string;
  /** Tramos por carretera del viaje guardado, si se han podido leer. */
  legs?: Readonly<Record<string, Leg>>;
  children: ReactNode;
}

/**
 * Crea el store del editor a partir del itinerario leído. Como el del visor,
 * es uno por viaje: para cambiar de viaje hay que remontarlo (con `key`).
 */
export function EditorStoreProvider({ document, version, legs, children }: EditorStoreProviderProps) {
  const [store] = useState(() => createEditorStore(document, version, undefined, legs));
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
