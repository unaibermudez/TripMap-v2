import { readableTextOn } from '@/lib/color';
import { selectCurrentChapter } from '@/lib/store';
import { useTripStore } from '@/components/TripStoreProvider';
import { useStopSteps } from '@/components/useStopSteps';

export function Arrow({ direction, size = 18 }: { direction: 'prev' | 'next'; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={direction === 'prev' ? 'M19 12H5M11 6l-6 6 6 6' : 'M5 12h14M13 6l6 6-6 6'} />
    </svg>
  );
}

const OVERVIEW_ICON = (
  <svg
    width={18}
    height={18}
    viewBox="0 0 16 16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    className="shrink-0"
  >
    <path d="M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" />
  </svg>
);

/** El botón principal: relleno con el color del capítulo y el texto que más contrasta con él. */
const PRIMARY =
  'flex h-[52px] min-w-0 flex-1 shrink-0 cursor-pointer md:flex-none items-center justify-between gap-3 rounded-[4px] px-4 text-left hover:brightness-110 md:h-14 md:px-5';
const PRIMARY_LABEL =
  'text-[11px] leading-[1.3] font-medium tracking-[0.06em] uppercase';
const PRIMARY_NAME = 'truncate text-[15px] leading-[1.25] font-semibold md:text-base';

const KBD =
  'rounded-sm border border-line px-1.5 py-px font-mono text-xs leading-none text-secondary-strong';

/**
 * La acción principal de la parada en la tarjeta de escritorio, siempre en el
 * mismo sitio: «Siguiente», en el color del capítulo y con el nombre de a dónde
 * lleva, y «Anterior» como enlace debajo. En la última parada la principal es
 * ver el viaje entero; en la primera, si hay portada, la secundaria vuelve a
 * ella. En móvil la lleva la hoja (`BottomSheet`).
 */
export function StopNav({ className = '' }: { className?: string }) {
  const chapter = useTripStore(selectCurrentChapter);
  const { back, next, showWholeTrip } = useStopSteps();
  const primaryStyle = { backgroundColor: chapter.color, color: readableTextOn(chapter.color) };

  return (
    <div
      className={`mt-auto flex shrink-0 gap-2 border-t border-hairline px-4 pt-2 pb-3 md:flex-col md:gap-1.5 md:px-5 md:pt-4 md:pb-3 ${className}`}
    >
      {next !== null ? (
        <button
          type="button"
          aria-label={`Siguiente parada: ${next.name}`}
          aria-keyshortcuts="ArrowRight"
          onClick={next.run}
          className={PRIMARY}
          style={primaryStyle}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className={PRIMARY_LABEL}>Siguiente parada</span>
            <span className={PRIMARY_NAME}>{next.name}</span>
          </span>
          <span className="flex items-center gap-2.5">
            <kbd
              aria-hidden="true"
              className="hidden rounded-[3px] border border-current/35 px-1.5 py-px font-mono text-xs leading-none md:inline"
            >
              →
            </kbd>
            <Arrow direction="next" size={20} />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={showWholeTrip}
          className={`${PRIMARY} justify-center`}
          style={primaryStyle}
        >
          {OVERVIEW_ICON}
          <span className={PRIMARY_NAME}>Ver el viaje entero</span>
        </button>
      )}

      <div className="hidden items-center justify-between gap-3 md:flex">
        {back === null ? (
          <span />
        ) : (
          <button
            type="button"
            onClick={back.run}
            className="flex min-w-0 cursor-pointer items-center gap-1.5 py-1.5 text-left text-[13px] text-secondary hover:text-title"
          >
            <Arrow direction="prev" size={14} />
            <span className="truncate">{back.label}</span>
          </button>
        )}
        {/* Solo donde hay teclado: en táctil las flechas no existen. */}
        <p className="hidden shrink-0 items-center gap-1.5 text-[13px] text-secondary keyboard:flex">
          <kbd className={KBD}>←</kbd>
          <kbd className={KBD}>→</kbd>
          para moverte
        </p>
      </div>
    </div>
  );
}
