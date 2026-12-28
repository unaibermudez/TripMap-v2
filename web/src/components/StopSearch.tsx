import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ACTIVE_CARD_ID } from '@/components/BottomSheet';
import { DayList } from '@/components/DayList';
import { Arrow } from '@/components/StopNav';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { dayGroups, filterDayGroups } from '@/lib/days';

/**
 * La búsqueda de paradas a pantalla completa. Es un `<dialog>` modal, que deja
 * inerte lo demás y devuelve el foco al cerrarse; solo existe mientras está
 * abierto. «Atrás» lo cierra desde el historial (`urlSync`).
 */
export function StopSearch() {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => dayGroups(trip), [trip]);
  const found = filterDayGroups(groups, query);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    dialog.showModal();
    inputRef.current?.focus();
    // Cerrado antes de salir del DOM, el navegador devuelve el foco.
    return () => dialog.close();
  }, []);

  const close = () => tripStore.getState().closeSearch();

  const pick = (index: number) => {
    tripStore.getState().pickStop(index);
    requestAnimationFrame(() => document.getElementById(ACTIVE_CARD_ID)?.focus({ preventScroll: true }));
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Buscar una parada"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // Chrome cierra a la segunda Escape aunque se cancele la primera. `close`
      // llega en otra tarea: si sigue abierto, no es de ahora.
      onClose={(event) => {
        if (!event.currentTarget.open) close();
      }}
      className="m-0 size-full max-h-none max-w-none flex-col border-0 bg-plate pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-ui open:flex"
    >
      <div className="m-3 mb-0 flex h-[52px] shrink-0 items-center gap-1 rounded-full bg-raised-2 px-1 focus-within:outline-2 focus-within:outline-accent">
        <button
          type="button"
          aria-label="Cerrar la búsqueda"
          onClick={close}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-title"
        >
          <Arrow direction="prev" size={20} />
        </button>
        <input
          ref={inputRef}
          type="search"
          aria-label="Buscar una parada"
          placeholder="Buscar una parada"
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // En un campo de búsqueda, Esc solo lo vaciaría.
            if (event.key !== 'Escape') return;
            event.preventDefault();
            close();
          }}
          className="h-11 min-w-0 flex-1 bg-transparent pr-4 text-base text-title outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none"
        />
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
        <DayList groups={found} onPick={pick} />
        <p role="status" className="px-4 pt-4 text-[15px] text-secondary empty:p-0">
          {found.length === 0 ? `No hay ninguna parada con «${query.trim()}».` : ''}
        </p>
      </div>
    </dialog>
  );
}
