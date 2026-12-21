import { useEffect, useState, type CSSProperties } from 'react';
import { BottomSheet } from '@/components/BottomSheet';
import { ChaptersLegend } from '@/components/ChaptersLegend';
import { Gallery } from '@/components/Gallery';
import { MapView } from '@/components/MapView';
import { StopPanel } from '@/components/StopPanel';
import { Timeline } from '@/components/Timeline';
import { TripIntro } from '@/components/TripIntro';
import { TripTitle } from '@/components/TripTitle';
import type { GeometryTable } from '@/lib/route';
import { keyAction } from '@/lib/keyboard';
import { layoutCssVars } from '@/lib/layout';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { syncStoreWithUrl } from '@/lib/urlSync';

interface AppProps {
  /** Rutas de carretera por parada de llegada. */
  geometries: GeometryTable;
  /** En la vista del dueño, el enlace al editor del viaje. */
  editHref?: string;
  /** En un itinerario, la acción de duplicarla. */
  onDuplicate?: () => void;
}

/**
 * El visor de un viaje. Mapa, timeline y panel viven aquí dentro y se hablan
 * solo a través del store.
 */
export function App({ geometries, editHref, onDuplicate }: AppProps) {
  const tripStore = useTripStoreApi();
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const isOverview = useTripStore((state) => state.isOverview);
  const isGalleryOpen = useTripStore((state) => state.isGalleryOpen);
  const isIntro = useTripStore((state) => state.isIntro);
  // Altura de la hoja de móvil mientras se arrastra. Vive aquí, y no en la
  // hoja, porque la atribución del mapa la sigue a través de `--sheet-h`. Solo
  // al soltar pasa algo al store.
  const [sheetDragHeight, setSheetDragHeight] = useState<number | null>(null);

  // `?stop=<id>` en los dos sentidos (§3.2). La URL se aplica al montar.
  useEffect(() => syncStoreWithUrl(tripStore), [tripStore]);

  // Un único listener para toda la página: qué hace cada tecla depende del
  // estado (galería abierta, vista general) y eso lo decide `keyAction`.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = tripStore.getState();
      const action = keyAction(event, state);
      if (action === null) return;

      state[action]();
      if (action === 'next' || action === 'prev') state.dismissHint('keys');
      // Si no, además de navegar se desplazaría la pista o la página entera. Con
      // Esc, además, el navegador pediría cerrar el diálogo de la galería por su
      // cuenta: así lo cierra solo el store (Gallery.tsx).
      event.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tripStore]);

  // El mapa va a sangre y todo lo demás flota encima como placas. Las medidas
  // salen de `@/lib/layout` como variables CSS, las mismas que usa la cámara.
  return (
    <div
      // Oculta las placas tras la galería (global.css).
      data-gallery-open={isGalleryOpen ? '' : undefined}
      className="relative h-full w-full overflow-hidden bg-basalt"
      style={layoutCssVars({ isOverview, isPanelOpen, isIntro }, sheetDragHeight) as CSSProperties}
    >
      <MapView
        geometries={geometries}
        renderTitle={(onShowOverview) =>
          isIntro ? null : (
            <TripTitle editHref={editHref} onDuplicate={onDuplicate} onShowOverview={onShowOverview} />
          )
        }
      />
      {/* La portada sustituye al título, al raíl y a la tarjeta. */}
      {isIntro ? (
        <TripIntro editHref={editHref} onDuplicate={onDuplicate} />
      ) : (
        <>
          <BottomSheet dragHeight={sheetDragHeight} onDragHeight={setSheetDragHeight}>
            <Timeline />
            <StopPanel />
          </BottomSheet>
        </>
      )}
      {isOverview && <ChaptersLegend />}
      <Gallery />
    </div>
  );
}
