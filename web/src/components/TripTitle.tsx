import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import { tripDateRange } from '@/lib/dates';
import { OverviewIcon } from '@/components/MapControls';
import { useTripStore } from '@/components/TripStoreProvider';

const TITLE_ACTION =
  'cursor-pointer rounded-sm px-2 py-1 text-[13px] font-medium text-ui hover:bg-white/5 hover:text-title';

/**
 * Hasta dónde llega la placa sin meterse debajo de lo que tiene a la derecha: en
 * móvil, la columna de iconos; en escritorio, la tarjeta o la ficha; y desde
 * `wide`, la barra de controles.
 */
const MAX_WIDTH =
  'max-w-[calc(100%-3*var(--m-margin)-var(--icon-btn))] md:max-w-[calc(100%-var(--margin)-var(--attrib-right))] wide:max-w-[calc(100%-var(--margin)-var(--toolbar-stack-gap)-var(--plates-right)-var(--toolbar-w))]';

/**
 * Placa del título del viaje, arriba a la izquierda: el título en serif y las
 * fechas en mono (en móvil, cortas). Si hay «Editar» o «Duplicar», las acciones
 * van en una segunda fila, junto a las fechas: en la del título no caben. Un
 * título que no quepa pasa a dos líneas.
 */
export function TripTitle({
  editHref,
  onDuplicate,
  onShowOverview,
}: {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  onShowOverview: () => void;
}) {
  const trip = useTripStore((state) => state.trip);
  const isOverview = useTripStore((state) => state.isOverview);
  const hasAction = editHref !== undefined || onDuplicate !== undefined;
  const plate = useRef<HTMLElement>(null);

  // La barra de controles va debajo entre `md` y `wide`: sigue el alto real de la placa.
  useLayoutEffect(() => {
    const element = plate.current;
    const parent = element?.parentElement;
    if (!element || !parent || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      parent.style.setProperty('--title-h', `${element.offsetHeight}px`);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      parent.style.removeProperty('--title-h');
    };
  }, []);

  const title = (
    <h1
      // El relleno deja sitio a los trazos bajos, que `line-clamp` recortaría.
      className={`-mb-1 line-clamp-2 min-w-0 pb-1 text-balance font-serif text-[22px] font-medium text-title md:leading-[1.1] ${
        hasAction ? 'leading-[1.1]' : 'leading-none'
      }`}
    >
      {trip.title}
    </h1>
  );
  const dates = (
    <>
      <span className="font-mono text-[11px] leading-[1.3] whitespace-nowrap text-secondary md:hidden">
        {tripDateRange(trip, 'short')}
      </span>
      <span className="hidden font-mono text-xs leading-[1.3] text-secondary md:inline">{tripDateRange(trip)}</span>
    </>
  );
  // En móvil la placa no tiene sitio: su botón es el de la columna de iconos.
  const overview = (
    <button
      type="button"
      aria-pressed={isOverview}
      onClick={onShowOverview}
      className={`${TITLE_ACTION} hidden items-center gap-2 px-3 aria-pressed:bg-white/7 aria-pressed:text-title md:flex ${
        hasAction ? 'h-8' : 'h-9 shrink-0'
      }`}
    >
      <OverviewIcon size={16} />
      {/* Donde la placa no tiene sitio para el texto, solo el icono; el nombre sigue ahí. */}
      <span className={hasAction ? 'sr-only min-[80rem]:not-sr-only' : 'sr-only wide:not-sr-only'}>Vista general</span>
    </button>
  );
  const position = `map-plate absolute top-[var(--m-margin)] left-[var(--m-margin)] px-3 md:top-[var(--margin)] md:left-[var(--margin)] md:px-4 ${MAX_WIDTH}`;

  if (!hasAction) {
    return (
      <header ref={plate} className={`${position} flex items-center gap-3 py-[9px] md:gap-4 md:py-3`}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 md:flex-col md:flex-nowrap md:items-start">
          {title}
          {dates}
        </div>
        {overview}
      </header>
    );
  }

  return (
    <header ref={plate} className={`${position} flex flex-col gap-1 pt-[9px] pb-1 md:pt-3 md:pb-2`}>
      {title}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        {dates}
        <div className="-mr-2 flex items-center gap-1">
          {overview}
          {editHref === undefined ? null : (
            <Link to={editHref} className={`${TITLE_ACTION} flex h-8 items-center`}>
              Editar
            </Link>
          )}
          {onDuplicate === undefined ? null : (
            <button type="button" onClick={onDuplicate} className={`${TITLE_ACTION} flex h-8 items-center`}>
              Duplicar
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
