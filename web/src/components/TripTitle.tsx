import { Link } from 'react-router';
import { tripDateRange } from '@/lib/dates';
import { useTripStore } from '@/components/TripStoreProvider';

/**
 * Placa del título del viaje, arriba a la izquierda. En escritorio lleva el
 * rótulo de la aplicación y las fechas con año debajo; en móvil, título y
 * fechas cortas en una sola línea.
 */
export function TripTitle({ editHref, onDuplicate }: { editHref?: string | undefined; onDuplicate?: (() => void) | undefined }) {
  const trip = useTripStore((state) => state.trip);

  return (
    <header className="plate absolute top-[var(--m-margin)] left-[var(--m-margin)] flex items-baseline gap-2.5 px-3 py-[9px] md:top-[var(--margin)] md:left-[var(--margin)] md:flex-col md:items-start md:gap-1 md:px-[18px] md:pt-3.5 md:pb-4">
      <Link
        to="/"
        aria-label="TripMap: volver al inicio"
        className="-m-2 flex items-center gap-1.5 p-2 font-mono text-[11px] leading-[1.3] tracking-[0.14em] text-secondary-strong uppercase hover:text-title md:m-0 md:p-0"
      >
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 3 5 8l5 5" />
        </svg>
        <span className="hidden md:inline">TripMap</span>
      </Link>
      <h1 className="font-serif text-[22px] leading-none font-medium text-title md:text-4xl md:leading-none">
        {trip.title}
      </h1>
      <span className="font-mono text-[11px] leading-[1.3] text-secondary md:hidden">
        {tripDateRange(trip, 'short')}
      </span>
      <span className="hidden font-mono text-xs leading-[1.3] text-secondary md:inline">
        {tripDateRange(trip)}
      </span>
      {editHref === undefined ? null : (
        <Link to={editHref} className="font-mono text-[11px] leading-[1.3] tracking-[0.14em] text-ui uppercase underline-offset-2 hover:text-title hover:underline md:mt-1.5">
          Editar
        </Link>
      )}
      {onDuplicate === undefined ? null : (
        <button type="button" onClick={onDuplicate} className="cursor-pointer text-left font-mono text-[11px] leading-[1.3] tracking-[0.14em] text-ui uppercase underline-offset-2 hover:text-title hover:underline md:mt-1.5">
          Duplicar
        </button>
      )}
    </header>
  );
}
