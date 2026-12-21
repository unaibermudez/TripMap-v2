import { Link } from 'react-router';
import { tripDateRange } from '@/lib/dates';
import { OverviewIcon } from '@/components/MapControls';
import { useTripStore } from '@/components/TripStoreProvider';

const TITLE_ACTION =
  'cursor-pointer rounded-sm px-2 py-1 text-[13px] font-medium text-ui hover:bg-white/5 hover:text-title';

/**
 * Placa del título del viaje, arriba a la izquierda: el título en serif y las
 * fechas en mono debajo (en móvil, en una sola línea y con fechas cortas). Las
 * acciones, «Vista general» y, del dueño, «Editar» o «Duplicar», van a su derecha.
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

  return (
    <header className="map-plate absolute top-[var(--m-margin)] left-[var(--m-margin)] flex items-center gap-3 px-3 py-[9px] md:top-[var(--margin)] md:left-[var(--margin)] md:gap-4 md:px-4 md:py-3">
      <div className="flex items-baseline gap-2.5 md:flex-col md:items-start md:gap-1">
        <h1 className="font-serif text-[22px] leading-none font-medium text-title md:leading-[1.1]">
          {trip.title}
        </h1>
        <span className="font-mono text-[11px] leading-[1.3] text-secondary md:hidden">
          {tripDateRange(trip, 'short')}
        </span>
        <span className="hidden font-mono text-xs leading-[1.3] text-secondary md:inline">
          {tripDateRange(trip)}
        </span>
      </div>
      {/* En móvil la placa no tiene sitio: su botón es el de la columna de iconos. */}
      <button
        type="button"
        aria-pressed={isOverview}
        onClick={onShowOverview}
        className={`${TITLE_ACTION} hidden h-9 items-center gap-2 px-3 aria-pressed:bg-white/7 aria-pressed:text-title md:flex`}
      >
        <OverviewIcon size={16} />
        {/* Por debajo del breakpoint `wide` la placa no tiene sitio para el texto: solo el icono, y el nombre sigue ahí. */}
        <span className="sr-only wide:not-sr-only">Vista general</span>
      </button>
      {editHref === undefined ? null : (
        <Link to={editHref} className={TITLE_ACTION}>
          Editar
        </Link>
      )}
      {onDuplicate === undefined ? null : (
        <button type="button" onClick={onDuplicate} className={TITLE_ACTION}>
          Duplicar
        </button>
      )}
    </header>
  );
}
