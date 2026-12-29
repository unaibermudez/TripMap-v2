import { otherBasemap } from '@/lib/basemap';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/** Botón redondo del mapa: cambia al otro basemap. */
export function BasemapButton({ className, id }: { className: string; id?: string }) {
  const tripStore = useTripStoreApi();
  const basemapId = useTripStore((state) => state.basemapId);
  const target = otherBasemap(basemapId);

  return (
    <button
      id={id}
      type="button"
      aria-label={`Cambiar a ${target.label.toLowerCase()}`}
      title={`Cambiar a ${target.label.toLowerCase()}`}
      onClick={() => tripStore.getState().setBasemap(target.id)}
      className={className}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
      >
        <path d="M8 1.5 14.5 5 8 8.5 1.5 5 8 1.5Z" />
        <path d="M1.5 8 8 11.5 14.5 8M1.5 11 8 14.5 14.5 11" />
      </svg>
    </button>
  );
}
