import { BASEMAP_LIST, otherBasemap } from '@/lib/basemap';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * Conmutador SATÉLITE / MAPA de la barra de escritorio. Como todo lo demás,
 * solo lee del store y dispara una acción suya (§3).
 */
export function BasemapSwitcher() {
  const tripStore = useTripStoreApi();
  const basemapId = useTripStore((state) => state.basemapId);

  return (
    <div role="group" aria-label="Tipo de mapa" className="flex items-stretch border-l border-hairline px-1.5">
      {BASEMAP_LIST.map((basemap) => {
        const active = basemap.id === basemapId;

        return (
          <button
            key={basemap.id}
            type="button"
            aria-pressed={active}
            onClick={() => tripStore.getState().setBasemap(basemap.id)}
            className={`cursor-pointer px-2.5 font-mono text-[11px] tracking-[0.1em] uppercase ${
              active ? 'text-title shadow-[inset_0_-2px_0_var(--color-title)]' : 'text-muted hover:text-ui'
            }`}
          >
            {basemap.label}
          </button>
        );
      })}
    </div>
  );
}

/** Botón de icono de la columna de móvil: cambia al otro basemap. */
export function BasemapButton({ className }: { className: string }) {
  const tripStore = useTripStoreApi();
  const basemapId = useTripStore((state) => state.basemapId);
  const target = otherBasemap(basemapId);

  return (
    <button
      type="button"
      aria-label={`Cambiar a ${target.label.toLowerCase()}`}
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
