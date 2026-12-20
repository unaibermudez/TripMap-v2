import { menuKeyTarget } from '@/lib/menuKeys';

export type EditorTab = 'list' | 'map' | 'proposals';

export const EDITOR_TABS: readonly { id: EditorTab; label: string }[] = [
  { id: 'list', label: 'Lista' },
  { id: 'map', label: 'Mapa' },
];

/** Las pestañas visibles: la de propuestas solo existe con el panel abierto. */
export function editorTabs(withProposals: boolean): readonly { id: EditorTab; label: string }[] {
  return withProposals ? [...EDITOR_TABS, { id: 'proposals', label: 'Propuestas' }] : EDITOR_TABS;
}

/**
 * El índice de la pestaña a la que va el foco con una tecla de flecha, Inicio o
 * Fin (con vuelta al principio y al final); `null` si la tecla no es de las pestañas.
 */
export function tabKeyTarget(key: string, index: number, count: number): number | null {
  if (key === 'ArrowDown' || key === 'ArrowUp') return null;
  const equivalent = key === 'ArrowRight' ? 'ArrowDown' : key === 'ArrowLeft' ? 'ArrowUp' : key;
  const target = menuKeyTarget(equivalent, index, count);
  return typeof target === 'number' ? target : null;
}
