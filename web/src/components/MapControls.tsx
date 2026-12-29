import { useCallback, type ReactNode } from 'react';
import { BasemapButton } from '@/components/BasemapSwitcher';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { isSheetCovering } from '@/lib/layout';

interface MapControlsProps {
  onZoomIn: (event: MouseEvent) => void;
  onZoomOut: (event: MouseEvent) => void;
  atMin: boolean;
  atMax: boolean;
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

const FOCUS_ICON = (
  <>
    <circle cx="8" cy="8" r="4.5" />
    <path d="M8 1v3M8 12v3M1 8h3M12 8h3" />
  </>
);
const OVERVIEW_ICON = <path d="M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" />;

const FRAMING_GROUP = 'Encuadre del mapa';
const FOCUS_LABEL = 'Centrar en la parada actual';

const BASEMAP_ID = 'basemap-button';

const ROUND_BUTTON =
  'flex size-[var(--icon-btn)] cursor-pointer items-center justify-center rounded-full border border-line bg-plate text-ui shadow-[0_4px_16px_rgb(0_0_0/0.35)] aria-pressed:text-accent';

/** Cada mitad de la píldora de zoom. */
const ZOOM_BUTTON =
  'flex h-12 cursor-pointer items-center justify-center first:rounded-t-full last:rounded-b-full aria-disabled:cursor-default aria-disabled:text-muted';

/**
 * Botones de abajo a la derecha. En móvil, encima de las tarjetas o de la hoja (a
 * altura completa no caben): tipo de mapa y, si se ha movido el mapa, «Centrar».
 * En escritorio, además, los dos encuadres, que reflejan `isOverview`, y el zoom.
 */
export function MapControls({ onZoomIn, onZoomOut, atMin, atMax }: MapControlsProps) {
  const tripStore = useTripStoreApi();
  const isMapMoved = useTripStore((state) => state.isMapMoved);
  const isOverview = useTripStore((state) => state.isOverview);
  const viewport = useViewportHeight();
  const covered = useTripStore((state) => isSheetCovering(state, viewport));
  // «Centrar» se va al usarla o al volver el mapa a su sitio: si tenía el foco,
  // pasa al botón de al lado y no se pierde.
  const keepFocus = useCallback((button: HTMLButtonElement) => () => {
    if (document.activeElement === button) document.getElementById(BASEMAP_ID)?.focus({ preventScroll: true });
  }, []);

  const zoomButton = (label: string, atEdge: boolean, onClick: (event: MouseEvent) => void, path: string) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      // `aria-disabled` y no `disabled`: al llegar al tope no pierde el foco.
      aria-disabled={atEdge}
      onClick={atEdge ? undefined : (event) => onClick(event.nativeEvent)}
      className={ZOOM_BUTTON}
    >
      <Icon>
        <path d={path} />
      </Icon>
    </button>
  );

  return (
    <div
      // En una ventana baja de móvil «Centrar» va al lado y no encima: no llega a los días.
      data-map-controls
      className={`pointer-events-none absolute right-[calc(var(--m-margin)+var(--safe-r))] bottom-[calc(var(--sheet-h)+var(--safe-b)+var(--m-margin))] flex flex-col items-end gap-2.5 *:pointer-events-auto max-md:[@media(max-height:479px)]:flex-row md:right-4 md:bottom-8 ${
        covered ? 'max-md:hidden' : ''
      }`}
    >
      {/* Siempre montada, para que se anuncie cuando cambia. */}
      <span role="status" className="sr-only md:hidden">
        {isMapMoved ? 'Mapa movido. Botón Centrar disponible.' : ''}
      </span>
      {isMapMoved && (
        <button
          type="button"
          ref={keepFocus}
          onClick={() => tripStore.getState().recenter()}
          className="flex h-12 w-28 cursor-pointer items-center justify-center gap-2 rounded-full border border-line bg-plate text-[15px] font-semibold text-title shadow-[0_4px_16px_rgb(0_0_0/0.35)] md:hidden"
        >
          <Icon>{FOCUS_ICON}</Icon>
          Centrar
        </button>
      )}
      <div role="group" aria-label={FRAMING_GROUP} className="hidden flex-col gap-2.5 md:flex">
        <button
          type="button"
          aria-label={FOCUS_LABEL}
          title={FOCUS_LABEL}
          aria-pressed={!isOverview}
          onClick={() => {
            // Desde la vista general saca de ella; en la parada, vuelve a encuadrarla.
            const state = tripStore.getState();
            if (state.isOverview) state.exitOverview();
            else state.recenter();
          }}
          className={ROUND_BUTTON}
        >
          <Icon>{FOCUS_ICON}</Icon>
        </button>
        <button
          type="button"
          aria-label="Vista general"
          title="Vista general"
          aria-pressed={isOverview}
          onClick={() => tripStore.getState().showOverview()}
          className={ROUND_BUTTON}
        >
          <Icon>{OVERVIEW_ICON}</Icon>
        </button>
      </div>
      <div role="group" aria-label="Tipo de mapa">
        <BasemapButton id={BASEMAP_ID} className={ROUND_BUTTON} />
      </div>
      <div
        role="group"
        aria-label="Zoom"
        className="hidden w-12 flex-col divide-y divide-line rounded-full border border-line bg-plate text-ui shadow-[0_4px_16px_rgb(0_0_0/0.35)] md:flex"
      >
        {zoomButton('Acercar', atMax, onZoomIn, 'M8 3v10M3 8h10')}
        {zoomButton('Alejar', atMin, onZoomOut, 'M3 8h10')}
      </div>
    </div>
  );
}
