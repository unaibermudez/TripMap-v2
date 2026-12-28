import { useSyncExternalStore } from 'react';
import { isMobileWidth } from '@/lib/layout';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

/**
 * Si toca la interfaz de móvil. Las tarjetas y la hoja no son el raíl y la
 * tarjeta de escritorio con otro CSS: se monta una cosa o la otra.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, () => isMobileWidth(window.innerWidth));
}

/** El alto de la ventana: en móvil decide si la hoja tiene media altura. */
export function useViewportHeight(): number {
  return useSyncExternalStore(subscribe, () => window.innerHeight);
}

export function useViewportWidth(): number {
  return useSyncExternalStore(subscribe, () => window.innerWidth);
}
