import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { ItineraryDocument } from '@/lib/editor';
import { createEditorStore, type EditorState, type EditorStore } from '@/lib/editorStore';

const EditorStoreContext = createContext<EditorStore | null>(null);

interface EditorStoreProviderProps {
  document: ItineraryDocument;
  /** ETag con el que se leyó `document`. */
  version: string;
  children: ReactNode;
}

/**
 * Crea el store del editor a partir del itinerario leído. Como el del visor,
 * es uno por viaje: para cambiar de viaje hay que remontarlo (con `key`).
 */
export function EditorStoreProvider({ document, version, children }: EditorStoreProviderProps) {
  const [store] = useState(() => createEditorStore(document, version));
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
