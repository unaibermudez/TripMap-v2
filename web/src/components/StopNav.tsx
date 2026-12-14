import { stepTargets } from '@/lib/panelText';
import { selectCurrentChapter } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

function Arrow({ direction, size = 18 }: { direction: 'prev' | 'next'; size?: number }) {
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

/** El botón principal: relleno con el color del capítulo, texto oscuro. */
const PRIMARY =
  'flex h-[52px] min-w-0 flex-1 shrink-0 cursor-pointer md:flex-none items-center justify-between gap-3 rounded-[3px] px-4 text-left text-basalt hover:brightness-110 md:h-[60px] md:px-5';
const PRIMARY_LABEL =
  'font-mono text-[9px] leading-[1.3] tracking-[0.14em] uppercase opacity-75 md:text-[10px]';
const PRIMARY_NAME = 'truncate text-[15px] leading-[1.25] font-bold md:text-base';

interface StopNavProps {
  className?: string;
}

/**
 * La acción principal de la parada, siempre en el mismo sitio: «Siguiente», en
 * el color del capítulo y con el nombre de a dónde lleva. «Anterior» queda
 * como acción secundaria: un enlace debajo en escritorio y un botón cuadrado al
 * lado en móvil. En la última parada la principal es ver el viaje entero; en
 * la primera, si hay portada, la secundaria vuelve a ella.
 */
export function StopNav({ className = '' }: StopNavProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const hasIntro = useTripStore((state) => state.hasIntro);
  const chapter = useTripStore(selectCurrentChapter);
  const { previous, next } = stepTargets(trip, currentStopIndex);

  // Sin parada anterior, «Anterior» lleva a la portada si la hay; si no, no se
  // pinta.
  const back = previous.exists
    ? { label: `Anterior: ${previous.name}`, run: () => tripStore.getState().prev() }
    : hasIntro
      ? { label: 'Volver a la portada', run: () => tripStore.getState().showIntro() }
      : null;

  return (
    <div
      className={`mt-auto flex shrink-0 gap-2 border-t border-hairline px-4 pt-2 pb-3 md:flex-col md:gap-1.5 md:px-5 md:pt-4 md:pb-3 ${className}`}
    >
      {back !== null && (
        <button
          type="button"
          aria-label={back.label}
          onClick={back.run}
          className="flex size-[52px] shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-white/18 text-title hover:bg-white/5 md:hidden"
        >
          <Arrow direction="prev" />
        </button>
      )}

      {next.exists ? (
        <button
          type="button"
          aria-label={`Siguiente parada: ${next.name}`}
          aria-keyshortcuts="ArrowRight"
          onClick={() => tripStore.getState().next()}
          className={PRIMARY}
          style={{ backgroundColor: chapter.color }}
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className={PRIMARY_LABEL}>Siguiente parada</span>
            <span className={PRIMARY_NAME}>{next.name}</span>
          </span>
          <span className="flex items-center gap-2.5">
            <kbd
              aria-hidden="true"
              className="hidden rounded-[3px] border border-basalt/35 px-1.5 py-px font-mono text-xs leading-none md:inline"
            >
              →
            </kbd>
            <Arrow direction="next" size={20} />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => tripStore.getState().showOverview()}
          className={`${PRIMARY} justify-center`}
          style={{ backgroundColor: chapter.color }}
        >
          {OVERVIEW_ICON}
          <span className={PRIMARY_NAME}>Ver el viaje entero</span>
        </button>
      )}

      {back !== null && (
        <button
          type="button"
          onClick={back.run}
          className="hidden cursor-pointer self-start py-1.5 text-[13px] text-secondary hover:text-title md:flex md:items-center md:gap-1.5"
        >
          <Arrow direction="prev" size={14} />
          {back.label}
        </button>
      )}
    </div>
  );
}
