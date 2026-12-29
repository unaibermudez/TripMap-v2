import { useTripStore } from '@/components/TripStoreProvider';
import { useViewportHeight } from '@/components/useIsMobile';
import { isSheetCovering } from '@/lib/layout';

/**
 * La píldora de «sin conexión», arriba: en móvil bajo el buscador y los días. Con
 * la hoja a altura completa la franja de mapa es para la atribución: como el
 * buscador y los botones, no se ve, pero se sigue anunciando.
 */
export function OfflineNotice() {
  const isOffline = useTripStore((state) => state.isOffline);
  const viewport = useViewportHeight();
  const covered = useTripStore((state) => isSheetCovering(state, viewport));

  return (
    // La región está desde el principio: insertada ya con texto puede no anunciarse.
    <div
      role="status"
      className={`pointer-events-none absolute inset-x-3 top-[calc(var(--safe-t)+128px)] z-[4] flex justify-center md:top-[68px] md:right-[76px] md:left-[calc(var(--panel-w)+16px)] ${
        covered ? 'max-md:sr-only' : ''
      }`}
    >
      {isOffline && (
        <p className="rounded-full border border-line bg-plate px-3.5 py-2 text-center text-[13px] leading-[18px] font-semibold text-title shadow-[0_4px_16px_rgb(0_0_0/0.35)]">
          Sin conexión. No recargues: el relato sigue aquí
        </p>
      )}
    </div>
  );
}
