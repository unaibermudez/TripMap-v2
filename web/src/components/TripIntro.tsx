import { Link } from 'react-router';
import { STOP_TITLE_ID } from '@/components/StopMeta';
import { readableTextOn } from '@/lib/color';
import { tripDateRange } from '@/lib/dates';
import { introStats } from '@/lib/panelText';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const TITLE_ID = 'trip-intro-title';

/**
 * La portada: qué viaje es, cuánto dura y por dónde se empieza. Tiene una sola
 * acción principal, «Empezar el viaje», en el color del primer capítulo. En
 * escritorio es una placa arriba a la izquierda, con la leyenda de capítulos a
 * la derecha; en móvil ocupa el sitio de la hoja.
 */
export function TripIntro({ editHref, onDuplicate }: { editHref?: string | undefined; onDuplicate?: (() => void) | undefined }) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const color = trip.chapters[0]?.color ?? 'var(--color-title)';

  const start = () => {
    tripStore.getState().startTrip();
    // La placa se va con la portada y el foco se iría con ella: pasa al título
    // de la primera parada en cuanto se pinta.
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus());
  };

  return (
    <section
      aria-labelledby={TITLE_ID}
      className="map-plate absolute inset-x-0 bottom-0 z-[3] flex h-[var(--sheet-h)] flex-col gap-3 rounded-b-none px-5 pt-5 pb-5 md:inset-x-auto md:top-[var(--margin)] md:bottom-auto md:left-[var(--margin)] md:h-auto md:w-[min(var(--intro-w),calc(100vw-var(--chip-w)-3*var(--margin)))] md:gap-5 md:rounded-lg md:p-8"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[10px] leading-[1.3] tracking-[0.16em] text-muted uppercase md:text-[11px]">
          TripMap
        </p>
        {editHref === undefined ? null : (
          <Link to={editHref} className="font-mono text-[11px] leading-[1.3] tracking-[0.14em] text-ui uppercase underline-offset-2 hover:text-title hover:underline">
            Editar
          </Link>
        )}
        {onDuplicate === undefined ? null : (
          <button type="button" onClick={onDuplicate} className="cursor-pointer font-mono text-[11px] leading-[1.3] tracking-[0.14em] text-ui uppercase underline-offset-2 hover:text-title hover:underline">
            Duplicar
          </button>
        )}
      </div>
      <div className="flex items-baseline gap-3 md:flex-col md:gap-1.5">
        <h1
          id={TITLE_ID}
          className="font-serif text-[40px] leading-[0.95] font-medium text-title md:text-[64px]"
        >
          {trip.title}
        </h1>
        <p className="font-mono text-xs text-secondary md:text-[13px]">{tripDateRange(trip)}</p>
      </div>
      {trip.summary !== undefined && (
        <p className="text-[15px] leading-[1.5] text-body md:text-base md:leading-[1.55]">
          {trip.summary}
        </p>
      )}
      <dl className="grid grid-cols-3 gap-3 border-y border-hairline py-3 md:py-4">
        {introStats(trip).map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse gap-0.5">
            <dt className="text-[13px] text-muted">{stat.label}</dt>
            <dd className="font-serif text-[28px] leading-none text-title md:text-[32px]">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex items-center gap-4 md:mt-0">
        <button
          type="button"
          aria-keyshortcuts="ArrowRight"
          onClick={start}
          className="flex h-[52px] flex-1 cursor-pointer items-center justify-center gap-2.5 rounded-[4px] px-6 text-base font-semibold hover:brightness-110 md:flex-none"
          style={{ backgroundColor: color, color: readableTextOn(color) }}
        >
          Empezar el viaje
          <svg
            width={18}
            height={18}
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <span aria-hidden="true" className="hidden text-[13px] text-muted md:inline">
          o pulsa{' '}
          <kbd className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-xs text-secondary-strong">
            →
          </kbd>
        </span>
      </div>
    </section>
  );
}
