import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { leavesSearch, PanelSearch, searchKeyDown } from '@/components/PanelSearch';
import { PhotoStrip } from '@/components/PhotoStrip';
import { SearchResults } from '@/components/SearchResults';
import { StopDetail, StopDetailFooter } from '@/components/StopDetail';
import { STOP_TITLE_ID } from '@/components/StopDetail';
import { Arrow } from '@/components/Arrow';
import { TRIP_TITLE_ID, TripActions, TripActionsNote, TripDetails, TripHeading, type TripOrigin } from '@/components/TripOverview';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { useKeepFocus } from '@/components/useKeepFocus';
import { dayGroups, filterDayGroups } from '@/lib/days';
import { panelScroll } from '@/lib/keyboard';
import { panelPhotoHeight } from '@/lib/layout';
import { arrivalSummary, sheetEyebrow } from '@/lib/panelText';
import { selectCurrentStop, type TripState } from '@/lib/store';
import { Link } from 'react-router';

/** El relato, en el panel y en la hoja: el `aria-controls` del asa de móvil. */
export const STOP_PANEL_CONTENT_ID = 'stop-panel-content';

const viewOf = (state: TripState): string => (state.isOverview ? 'trip' : `stop ${state.currentStopIndex}`);
const focusTargetOf = (state: TripState): string => (state.isOverview ? TRIP_TITLE_ID : STOP_TITLE_ID);

/** «Copiar y editar» y «Editar», en pequeño, en la cabecera de la parada. */
const HEADER_ACTION =
  'flex h-9 shrink-0 cursor-pointer items-center rounded-full bg-raised-2 px-4 text-sm font-semibold text-title no-underline';

interface StopPanelProps {
  distances: Record<string, number>;
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  origin?: TripOrigin;
}

/**
 * El panel izquierdo del escritorio: arriba, el buscador; debajo, los resultados
 * mientras se busca; en la portada y en la vista general, el viaje con sus
 * paradas por día; si no, la parada activa, con todo desplazándose
 * junto y «Anterior» y «Siguiente» fijos abajo. En móvil son las tarjetas y las
 * hojas (`MobileViewer`).
 */
export function StopPanel({ distances, editHref, onDuplicate, origin }: StopPanelProps) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const index = useTripStore((state) => state.currentStopIndex);
  const trip = useTripStore((state) => state.trip);
  const total = trip.stops.length;
  const isOverview = useTripStore((state) => state.isOverview);
  const isIntro = useTripStore((state) => state.isIntro);
  const width = useViewportWidth();
  const height = useViewportHeight();
  const arrival = arrivalSummary(index, stop.arrivalMode, distances[stop.id]);

  const scroller = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLParagraphElement>(null);
  // Si el nombre de la parada ya se ha ido por arriba: pasa a la cabecera.
  const [isNameGone, setNameGone] = useState(false);

  useKeepFocus(viewOf, focusTargetOf);

  // La búsqueda es solo de este panel: `null` es cerrada.
  const [query, setQuery] = useState<string | null>(null);
  const isSearching = query !== null;
  // Por dónde se leía al abrirla, para volver ahí si la parada no ha cambiado.
  const reading = useRef<{ view: string; top: number } | null>(null);
  const view = `${isOverview} ${stop.id}`;

  const changeQuery = (next: string | null) => {
    if (query === null && next !== null) reading.current = { view, top: scroller.current?.scrollTop ?? 0 };
    setQuery(next);
  };

  // Esc quita el foco de la búsqueda: al título, no al `body`.
  const escapeSearch = () => {
    setQuery(null);
    requestAnimationFrame(() => document.getElementById(focusTargetOf(tripStore.getState()))?.focus({ preventScroll: true }));
  };

  // Cambiar de parada por fuera (el mapa, los días, «atrás») la cierra.
  useEffect(() => setQuery(null), [stop.id, isOverview]);

  const pick = (result: number) => {
    setQuery(null);
    tripStore.getState().pickStop(result);
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus({ preventScroll: true }));
  };

  // Cada parada se lee desde arriba, y al volver a la lista queda a la vista la
  // fila de la que se viene. Sin `key` en el contenido: así la miniatura con el
  // foco lo conserva al cambiar de parada.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    element.scrollTop = 0;
    setNameGone(false);
    if (isSearching) return;
    const saved = reading.current;
    reading.current = null;
    if (saved?.view === view) {
      element.scrollTop = saved.top;
      return;
    }
    const row = isOverview && !isIntro ? element.querySelector('[aria-current]') : null;
    if (row === null) return;
    const box = element.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (target.bottom > box.bottom) element.scrollTop = target.top - box.top - (box.height - target.height) / 2;
  }, [isOverview, isIntro, stop.id, isSearching]);

  // Con el foco dentro del panel ya desplaza el navegador.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const element = scroller.current;
      const state = tripStore.getState();
      if (element === null || event.defaultPrevented || state.isGalleryOpen) return;
      const { target } = event;
      if (target instanceof Element && (element.contains(target) || target.closest('input, textarea, select, dialog, [role="menu"], .maplibregl-map'))) {
        return;
      }
      const top = panelScroll(event, element.clientHeight);
      if (top === null) return;
      element.scrollBy({ top });
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tripStore]);

  return (
    <aside
      aria-label="Detalle de la parada"
      className="absolute inset-y-0 left-0 z-[3] flex w-[var(--panel-w)] flex-col border-r border-line bg-plate"
    >
      <PanelSearch
        query={query}
        onChange={changeQuery}
        onEscape={escapeSearch}
        onSubmit={() => {
          // Sin texto no hay un «primero»: sería la primera parada del viaje.
          if (query === null || query.trim() === '') return;
          const first = filterDayGroups(dayGroups(trip), query)[0]?.stops[0];
          if (first !== undefined) pick(first.index);
        }}
      />

      {!isOverview && !isSearching && (
        <div className={`flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3 ${isNameGone ? 'border-hairline' : 'border-transparent'}`}>
          <button
            type="button"
            onClick={() => tripStore.getState().showOverview()}
            className="flex h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-full px-3 text-[15px] font-semibold text-title hover:bg-white/5"
          >
            <Arrow direction="prev" />
            <span className="truncate">
              {isNameGone ? <><span className="sr-only">Paradas: </span>{stop.name}</> : 'Paradas'}
            </span>
          </button>
          {onDuplicate !== undefined && (
            <button type="button" onClick={onDuplicate} className={HEADER_ACTION}>
              Copiar y editar
            </button>
          )}
          {editHref !== undefined && (
            <Link to={editHref} className={HEADER_ACTION}>
              Editar
            </Link>
          )}
        </div>
      )}

      <div
        ref={scroller}
        id={STOP_PANEL_CONTENT_ID}
        onScroll={(event) => {
          const heading = name.current;
          setNameGone(heading !== null && event.currentTarget.scrollTop >= heading.offsetTop + heading.offsetHeight);
        }}
        className="thin-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {query !== null ? (
          <div
            data-search=""
            onBlur={(event) => {
              if (leavesSearch(event)) setQuery(null);
            }}
            onKeyDown={(event) => searchKeyDown(event, escapeSearch)}
            // Un clic dentro no saca el foco del campo antes de elegir.
            onMouseDown={(event) => event.preventDefault()}
            className="pb-4"
          >
            <SearchResults query={query} onPick={pick} />
          </div>
        ) : isOverview ? (
          <section aria-labelledby={TRIP_TITLE_ID} className="pb-4">
            <div className="px-4 pt-4 wrap-anywhere">
              <TripHeading titleClassName="outline-none" origin={origin} />
            </div>
            <div className="flex flex-wrap gap-2.5 px-4 pt-3">
              <TripActions editHref={editHref} onDuplicate={onDuplicate} resumeClassName="" />
            </div>
            <TripActionsNote origin={origin} />
            <TripDetails currentIndex={isIntro ? undefined : index} />
          </section>
        ) : (
          <StopDetail
            height={panelPhotoHeight({ width, height })}
            wholePhoto
            header={
              <div className="px-4 pt-2 pb-3 wrap-anywhere">
                <p ref={name} className="font-serif text-[26px] leading-[1.2] font-medium text-title">
                  {stop.name}
                </p>
                <p className="mt-0.5 text-[15px] leading-5 text-secondary">{sheetEyebrow(stop, index, total)}</p>
                {arrival !== '' && <p className="text-[15px] leading-5 text-secondary">{arrival}</p>}
              </div>
            }
            afterPhoto={<PhotoStrip />}
          />
        )}
      </div>

      {!isOverview && !isSearching && <StopDetailFooter />}
    </aside>
  );
}
