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
      className="map-plate absolute top-[var(--margin)] left-[var(--margin)] z-[3] flex w-[min(var(--intro-w),calc(100vw-var(--chip-w)-3*var(--margin)))] flex-col gap-5 rounded-lg p-8"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[11px] leading-[1.3] tracking-[0.16em] text-muted uppercase">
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
      <div className="flex flex-col items-baseline gap-1.5">
        <h1
          id={TITLE_ID}
          className="font-serif text-[64px] leading-[0.95] font-medium text-title"
        >
          {trip.title}
        </h1>
        <p className="font-mono text-[13px] leading-[calc(1/0.75)] text-secondary">{tripDateRange(trip)}</p>
      </div>
      {trip.summary !== undefined && (
        <p className="text-base leading-[1.55] text-body">
          {trip.summary}
        </p>
      )}
      <dl className="grid grid-cols-3 gap-3 border-y border-hairline py-4">
        {introStats(trip).map((stat) => (
          <div key={stat.label} className="flex flex-col-reverse gap-0.5">
            <dt className="text-[13px] text-muted">{stat.label}</dt>
            <dd className="font-serif text-[32px] leading-none text-title">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center gap-4">
        <button
          type="button"
          aria-keyshortcuts="ArrowRight"
          onClick={start}
          className="flex h-[52px] cursor-pointer items-center justify-center gap-2.5 rounded-[4px] px-6 text-base font-semibold hover:brightness-110"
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
        <span aria-hidden="true" className="text-[13px] text-muted">
          o pulsa{' '}
          <kbd className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-xs text-secondary-strong">
            →
          </kbd>
        </span>
      </div>
    </section>
  );
}
