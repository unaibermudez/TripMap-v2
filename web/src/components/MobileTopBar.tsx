import { useEffect, useMemo, useRef } from 'react';
import { ViewerAccount, ViewerMenu } from '@/components/SiteHeader';
import { StopSearch } from '@/components/StopSearch';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { dayGroups } from '@/lib/days';
import { isSheetCovering } from '@/lib/layout';

const CHIP = 'flex h-11 shrink-0 cursor-pointer items-center';
const PILL =
  'flex h-9 items-center rounded-full border border-line bg-plate px-3.5 text-[15px] font-semibold whitespace-nowrap text-title group-aria-pressed:border-title group-aria-pressed:bg-title group-aria-pressed:text-basalt';

/** Los días con paradas, en una fila que se desliza; el activo se trae a la vista. */
function DayChips() {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const active = useTripStore((state) => (state.isOverview ? null : (state.trip.stops[state.currentStopIndex]?.dayStart ?? null)));
  const groups = useMemo(() => dayGroups(trip), [trip]);
  const scroller = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = scroller.current;
    const chip = element?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!element || !chip) return;
    element.scrollTo({
      left: chip.offsetLeft - (element.clientWidth - chip.offsetWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [active]);

  // Con un solo día la fila no lleva a ningún sitio que no esté ya en el mapa.
  if (groups.length < 2) return null;

  return (
    <nav
      ref={scroller}
      aria-label="Días del viaje"
      className="pointer-events-auto relative mt-2 flex gap-2 overflow-x-auto overscroll-x-contain pr-[calc(var(--m-margin)+var(--safe-r))] pl-[calc(var(--m-margin)+var(--safe-l))] [scrollbar-width:none]"
    >
      <button type="button" aria-pressed={active === null} onClick={() => tripStore.getState().showOverview()} className={`group ${CHIP}`}>
        <span className={PILL}>Viaje</span>
      </button>
      {groups.map((group) => (
        <button
          key={group.day}
          type="button"
          aria-pressed={active === group.day}
          onClick={() => {
            const first = group.stops[0];
            if (first !== undefined) tripStore.getState().goToStop(first.index);
          }}
          className={`group ${CHIP}`}
        >
          <span className={PILL}>{group.label}</span>
        </button>
      ))}
    </nav>
  );
}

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
        <DayChips />
      </div>
      {isSearchOpen && <StopSearch />}
    </>
  );
}
