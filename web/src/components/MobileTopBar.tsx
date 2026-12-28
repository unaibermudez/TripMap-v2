import { useEffect } from 'react';
import { ViewerAccount, ViewerMenu } from '@/components/SiteHeader';
import { DayChips } from '@/components/DayChips';
import { StopSearch } from '@/components/StopSearch';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { isSheetCovering } from '@/lib/layout';

/**
 * Lo de arriba del visor en móvil: el buscador, con el menú y la cuenta dentro,
 * y los días. La hoja a altura completa lo tapa.
 */
export function MobileTopBar() {
  const tripStore = useTripStoreApi();
  const title = useTripStore((state) => state.trip.title);
  const isOverview = useTripStore((state) => state.isOverview);
  const isSearchOpen = useTripStore((state) => state.isSearchOpen);
  const viewport = useViewportHeight();
  const covered = useTripStore((state) => isSheetCovering(state, viewport));

  // Al pasar a escritorio (un móvil que se gira) la búsqueda se va con esta
  // barra: que el store no la dé por abierta.
  useEffect(() => () => tripStore.getState().closeSearch(), [tripStore]);

  // Sin esto `env(safe-area-inset-*)` vale 0. Solo aquí: el resto de páginas no
  // está pensado para pintar bajo la muesca.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta === null) return;
    const before = meta.content;
    meta.content = `${before}, viewport-fit=cover`;
    return () => {
      meta.content = before;
    };
  }, []);

  return (
    <>
      {/* La ficha del viaje lleva su título; en la parada no hay otro a la vista. */}
      {!isOverview && <h1 className="sr-only">{title}</h1>}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 z-[5] pt-[calc(var(--m-margin)+var(--safe-t))] ${covered ? 'invisible' : ''}`}
      >
        <div className="pointer-events-auto mr-[calc(var(--m-margin)+var(--safe-r))] ml-[calc(var(--m-margin)+var(--safe-l))] flex h-[52px] items-center gap-1 rounded-full border border-line bg-plate px-1 shadow-[0_4px_16px_rgb(0_0_0/0.35)]">
          <ViewerMenu />
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => tripStore.getState().openSearch()}
            className="h-11 min-w-0 flex-1 cursor-pointer truncate rounded-full text-left text-base text-secondary"
          >
            Buscar en {title}
          </button>
          <ViewerAccount />
        </div>
        <DayChips className="pointer-events-auto mt-2 pr-[calc(var(--m-margin)+var(--safe-r))] pl-[calc(var(--m-margin)+var(--safe-l))]" />
      </div>
      {isSearchOpen && <StopSearch />}
    </>
  );
}
