import { stepTargets } from '@/lib/panelText';
import { selectCurrentChapter } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

function Arrow({ direction }: { direction: 'prev' | 'next' }) {
  return (
    <svg
      width={14}
      height={10}
      viewBox="0 0 14 10"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      className="shrink-0"
    >
      <path d={direction === 'prev' ? 'M13 5H1.5M5 1 1 5l4 4' : 'M1 5h11.5M9 1l4 4-4 4'} />
    </svg>
  );
}

// En escritorio, la palabra y la flecha en mono encima del nombre (76 px); en
// móvil, flecha y nombre en una fila (56 px) y la palabra solo para el lector
// de pantalla.
// El anillo de foco va por dentro: la tarjeta recorta lo que sale de ella.
const BUTTON =
  'flex min-w-0 items-center gap-2.5 px-4 focus-visible:-outline-offset-2 md:flex-col md:justify-center md:gap-1 md:px-5';
const LABEL =
  'flex items-center gap-1.5 font-mono text-[10px] leading-[1.3] tracking-[0.12em] uppercase';
const NAME = 'max-w-full truncate text-sm font-semibold md:text-[15px]';

/**
 * En un extremo del viaje el botón no se desactiva con `disabled`, que le
 * quitaría el foco a quien acaba de pulsarlo: se marca con `aria-disabled` y
 * el click no hace nada. Se apaga el contenido y no el botón, para que el
 * anillo de foco se siga viendo entero.
 */
function stateClasses(enabled: boolean): { button: string; content: string } {
  return enabled
    ? { button: 'cursor-pointer hover:bg-[#19242A]', content: '' }
    : { button: 'cursor-default', content: 'opacity-35' };
}

interface StopNavProps {
  className?: string;
}

/**
 * Anterior y siguiente, con el nombre de la parada a la que llevan. En los
 * extremos del viaje el botón queda desactivado y dice dónde se está.
 */
export function StopNav({ className = '' }: StopNavProps) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const chapter = useTripStore(selectCurrentChapter);
  const { previous, next } = stepTargets(trip, currentStopIndex);
  const previousState = stateClasses(previous.exists);
  const nextState = stateClasses(next.exists);

  return (
    <div
      className={`mt-auto grid h-14 shrink-0 grid-cols-2 border-t border-hairline md:h-[76px] ${className}`}
    >
      <button
        type="button"
        aria-disabled={previous.exists ? undefined : true}
        // Hay que comprobarlo: `prev` en la primera parada no se mueve, pero sí
        // saca de la vista general (`goToStop`).
        onClick={() => {
          if (previous.exists) tripStore.getState().prev();
        }}
        className={`${BUTTON} ${previousState.button} text-left md:items-start`}
      >
        <span className={`${LABEL} ${previousState.content} text-muted`}>
          <Arrow direction="prev" />
          <span className="sr-only md:not-sr-only">Anterior</span>
        </span>
        <span className={`${NAME} ${previousState.content} text-ui`}>{previous.name}</span>
      </button>
      <button
        type="button"
        aria-disabled={next.exists ? undefined : true}
        onClick={() => {
          if (next.exists) tripStore.getState().next();
        }}
        className={`${BUTTON} ${nextState.button} justify-end border-l border-hairline text-right md:items-end`}
      >
        {/* En móvil la flecha va detrás del nombre. */}
        <span
          className={`${LABEL} ${nextState.content} order-last md:order-none`}
          style={{ color: chapter.color }}
        >
          <span className="sr-only md:not-sr-only">Siguiente</span>
          <Arrow direction="next" />
        </span>
        <span className={`${NAME} ${nextState.content} text-title`}>{next.name}</span>
      </button>
    </div>
  );
}
