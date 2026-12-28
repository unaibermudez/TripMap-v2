import type { ReactNode } from 'react';
import { BasemapButton, BasemapSwitcher } from '@/components/BasemapSwitcher';
import { useTripStore } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { isSheetCovering } from '@/lib/layout';

interface MapControlsProps {
  onFocusStop: () => void;
  onShowOverview: () => void;
}

function Icon({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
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

export function OverviewIcon({ size }: { size: number }) {
  return <Icon size={size}>{OVERVIEW_ICON}</Icon>;
}

const TOOLBAR_BUTTON =
  'flex h-9 cursor-pointer items-center gap-2 rounded-sm px-3 text-[13px] font-medium hover:bg-white/5 aria-pressed:bg-white/7 aria-pressed:text-title';

const FRAMING_GROUP = 'Encuadre del mapa';
const FOCUS_LABEL = 'Centrar en la parada actual';

const ROUND_BUTTON =
  'flex size-[var(--icon-btn)] cursor-pointer items-center justify-center rounded-full border border-line bg-plate text-ui shadow-[0_4px_16px_rgb(0_0_0/0.35)] aria-pressed:text-accent';

/**
 * Encuadres del mapa y tipo de mapa. En escritorio, barra a la izquierda de la
 * tarjeta; en móvil, botones redondos abajo a la derecha, encima de las tarjetas
 * o de la hoja (a altura completa no caben). Las dos están en el DOM y el CSS
 * muestra una, así que no hay media query en JS. «Vista general» y
 * «Parada actual» (de nombre «Centrar en la parada actual») reflejan
 * `isOverview` del store.
 */
export function MapControls({ onFocusStop, onShowOverview }: MapControlsProps) {
  const isOverview = useTripStore((state) => state.isOverview);
  const isIntro = useTripStore((state) => state.isIntro);
  const viewport = useViewportHeight();
  const covered = useTripStore((state) => isSheetCovering(state, viewport));

  return (
    <>
      <div
        // Bajo el título y solo con iconos hasta `wide`; desde ahí, en la fila
        // del título, a la izquierda de la tarjeta (en la vista general, que no
        // tiene tarjeta, contra el margen derecho). `--title-h` es el alto real
        // de la placa del título, que mide `TripTitle`.
        // En la portada no hay título encima: va siempre arriba a la derecha.
        className={`map-plate absolute hidden h-[var(--toolbar-h)] items-center gap-0.5 p-1 md:flex ${
          isIntro
            ? 'top-[var(--margin)] right-[var(--margin)]'
            : 'top-[calc(var(--margin)+var(--title-h,var(--title-plate-h))+var(--toolbar-stack-gap))] left-[var(--margin)] wide:top-[var(--margin)] wide:right-[var(--plates-right)] wide:left-auto'
        } ${
          isOverview ? 'text-secondary-strong' : 'text-ui'
        }`}
      >
        <div role="group" aria-label={FRAMING_GROUP} className="flex items-center gap-0.5">
          <button
            type="button"
            // El texto visible es el del diseño; el nombre no puede ser igual
            // que el del cursor de la timeline, que también es «Parada actual».
            aria-label={FOCUS_LABEL}
            aria-pressed={!isOverview}
            onClick={onFocusStop}
            className={TOOLBAR_BUTTON}
          >
            <Icon size={16}>{FOCUS_ICON}</Icon>
            <span className="hidden wide:inline">Parada actual</span>
          </button>
          {/* Fuera de la portada, «Vista general» está en la placa del título. */}
          {isIntro && (
            <button
              type="button"
              aria-pressed={isOverview}
              onClick={onShowOverview}
              className={TOOLBAR_BUTTON}
            >
              <Icon size={16}>{OVERVIEW_ICON}</Icon>
              <span className="sr-only wide:not-sr-only">Vista general</span>
            </button>
          )}
        </div>
        <BasemapSwitcher />
      </div>

      <div
        // En una ventana baja la columna no cabe entre los días y lo de abajo:
        // van en fila.
        className={`absolute right-[calc(var(--m-margin)+var(--safe-r))] bottom-[calc(var(--sheet-h)+var(--safe-b)+var(--m-margin))] flex flex-col gap-2.5 md:hidden [@media(max-height:479px)]:flex-row ${
          covered ? 'hidden' : ''
        }`}
      >
        <div role="group" aria-label={FRAMING_GROUP} className="flex flex-col gap-2.5 [@media(max-height:479px)]:flex-row">
          <button
            type="button"
            aria-label={FOCUS_LABEL}
            aria-pressed={!isOverview}
            onClick={onFocusStop}
            className={ROUND_BUTTON}
          >
            <Icon size={20}>{FOCUS_ICON}</Icon>
          </button>
          <button
            type="button"
            aria-label="Vista general"
            aria-pressed={isOverview}
            onClick={onShowOverview}
            className={ROUND_BUTTON}
          >
            <Icon size={20}>{OVERVIEW_ICON}</Icon>
          </button>
        </div>
        <BasemapButton className={ROUND_BUTTON} />
      </div>
    </>
  );
}
