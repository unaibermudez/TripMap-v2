import { useEffect, useRef, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ViewerMenu } from '@/components/SiteHeader';
import { useTripStore } from '@/components/TripStoreProvider';

interface PanelSearchProps {
  /** `null` con la búsqueda cerrada. */
  query: string | null;
  onChange: (query: string | null) => void;
  /** Enter: abrir el primer resultado. */
  onSubmit: () => void;
  /** Pulsar el campo o «/»: se quiere buscar, no solo se pasa con el tabulador. */
  onActivate: () => void;
  /** Esc: cerrar la búsqueda. */
  onEscape: () => void;
}

/**
 * Cierra la búsqueda cuando el foco sale de ella: del campo, la X y los
 * resultados, marcados con `data-search`.
 */
export function leavesSearch(event: FocusEvent<HTMLElement>): boolean {
  // Al cambiar de ventana el campo sigue siendo el elemento activo.
  if (document.activeElement === event.target) return false;
  return !(event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-search]') !== null);
}

/**
 * El teclado de todo lo marcado con `data-search`: Esc cierra la búsqueda y
 * ← → no cambian de parada con ella abierta. Ninguna llega a los atajos del visor.
 */
export function searchKeyDown(event: ReactKeyboardEvent, onEscape: () => void): void {
  if (event.key !== 'Escape' && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.stopPropagation();
  if (event.key !== 'Escape') return;
  event.preventDefault();
  onEscape();
}

/** El buscador del panel de escritorio, con el menú dentro. «/» lo enfoca. */
export function PanelSearch({ query, onChange, onSubmit, onActivate, onEscape }: PanelSearchProps) {
  const title = useTripStore((state) => state.trip.title);
  const isGalleryOpen = useTripStore((state) => state.isGalleryOpen);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isGalleryOpen) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, dialog, [role="menu"]')) return;
      event.preventDefault();
      input.current?.focus();
      onActivate();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isGalleryOpen, onActivate]);

  return (
    <div className="m-3 mb-0 flex h-[52px] shrink-0 items-center gap-1 rounded-full border border-line bg-plate px-1 shadow-[0_4px_16px_rgb(0_0_0/0.35)] focus-within:outline-2 focus-within:outline-accent">
      <ViewerMenu />
      <div
        data-search=""
        className="flex min-w-0 flex-1 items-center"
        onBlur={(event) => {
          if (leavesSearch(event)) onChange(null);
        }}
        onKeyDown={(event) => searchKeyDown(event, onEscape)}
      >
        <input
          ref={input}
          type="search"
          aria-label="Buscar una parada"
          aria-keyshortcuts="/"
          placeholder={`Buscar en ${title}`}
          autoComplete="off"
          value={query ?? ''}
          onFocus={() => onChange(query ?? '')}
          onClick={onActivate}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSubmit();
            // Nada de lo que se teclea en el campo es un atajo («/», Re Pág…).
            // Esc, ← y → siguen hasta el contenedor, que los para.
            if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(event.key)) event.stopPropagation();
          }}
          className="h-11 min-w-0 flex-1 truncate bg-transparent pr-2 text-base text-title outline-none placeholder:text-secondary [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query !== null && query !== '' && (
          <button
            type="button"
            aria-label="Vaciar la búsqueda"
            // Sin robar el foco al campo.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('');
              input.current?.focus();
            }}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-title"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="m3.5 3.5 9 9m0-9-9 9" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
