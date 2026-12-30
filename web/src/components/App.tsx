import { useEffect, useState, type CSSProperties } from 'react';
import type { Author } from '@/lib/author';
import { CopiedNotice } from '@/components/CopiedNotice';
import { DesktopTopBar } from '@/components/DesktopTopBar';
import { Gallery } from '@/components/Gallery';
import type { TripOrigin } from '@/components/TripOverview';
import { MapView } from '@/components/MapView';
import { MobileTopBar } from '@/components/MobileTopBar';
import { MobileViewer } from '@/components/MobileViewer';
import { OfflineNotice } from '@/components/OfflineNotice';
import { ShareProvider } from '@/components/Share';
import { StopPanel } from '@/components/StopPanel';
import type { GeometryTable } from '@/lib/route';
import { isEndingPlaying, lastPhoto } from '@/lib/ending';
import { useCreateExit } from '@/components/useCreateExit';
import { keyAction } from '@/lib/keyboard';
import { useCardGrowth } from '@/components/useCardGrowth';
import { endSheetHeight, isMobileWidth, isSheetCovering, layoutCssVars, tripCompactHeight } from '@/lib/layout';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useIsMobile, useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { watchConnection } from '@/lib/connection';
import { syncStoreWithUrl } from '@/lib/urlSync';

interface AppProps {
  /** Rutas de carretera por parada de llegada. */
  geometries: GeometryTable;
  /** Metros por carretera por parada de llegada. */
  distances: Record<string, number>;
  /** En la vista del dueño, el enlace al editor del viaje. */
  editHref?: string;
  /** En un viaje público, la acción de duplicarlo. */
  onDuplicate?: () => void;
  /** Qué se duplica: decide lo que se explica de la copia. */
  idea?: boolean;
  /** Quién firma un viaje público; en un enlace secreto no se pasa. */
  author?: Author | undefined;
  /** El slug de un viaje público: con él se puede compartir. */
  shareSlug?: string | undefined;
  /** La copia recién creada. */
  isCopy?: boolean;
}

/**
 * El visor de un viaje. Mapa, días y panel viven aquí dentro y se hablan
 * solo a través del store.
 */
export function App({ geometries, distances, editHref, onDuplicate, idea = false, author, isCopy = false, shareSlug }: AppProps) {
  const tripStore = useTripStoreApi();
  let origin: TripOrigin;
  if (onDuplicate !== undefined) origin = idea ? 'idea' : 'trip';
  else if (isCopy) origin = 'copy';
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const isPanelFolded = useTripStore((state) => state.isPanelFolded);
  const isOverview = useTripStore((state) => state.isOverview);
  const isGalleryOpen = useTripStore((state) => state.isGalleryOpen);
  const isSheetFull = useTripStore((state) => state.isSheetFull);
  const tripSheet = useTripStore((state) => state.tripSheet);
  const viewport = useViewportHeight();
  const viewportWidth = useViewportWidth();
  const hasActionRow = editHref !== undefined || onDuplicate !== undefined || shareSlug !== undefined;
  // Donde no cabe la media altura, la hoja de la parada abre completa.
  const covering = isSheetCovering({ isOverview, isPanelOpen, isSheetFull, tripSheet }, viewport);
  const isMobile = useIsMobile();
  const cardGrowth = useCardGrowth(viewport);
  const arrival = useTripStore((state) => state.arrival);
  const ending = useTripStore((state) => state.ending);
  const isEnding = ending !== null;
  const isLastStop = useTripStore((state) => state.currentStopIndex === state.trip.stops.length - 1);
  const hasPhoto = useTripStore((state) => lastPhoto(state.trip) !== null);
  const createExit = useCreateExit();
  const exits = Number(shareSlug !== undefined) + Number(createExit !== null);
  // Altura de la hoja de móvil mientras se arrastra. Vive aquí, y no en la
  // hoja, porque los botones y la atribución del mapa la siguen a través de `--sheet-h`. Solo
  // al soltar pasa algo al store.
  const [sheetDragHeight, setSheetDragHeight] = useState<number | null>(null);

  // `?stop=<id>` en los dos sentidos (§3.2). La URL se aplica al montar.
  useEffect(() => syncStoreWithUrl(tripStore, () => isMobileWidth(window.innerWidth)), [tripStore]);

  useEffect(() => watchConnection(tripStore), [tripStore]);

  // Un único listener para toda la página: qué hace cada tecla depende del
  // estado (galería abierta, vista general) y eso lo decide `keyAction`.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // La Esc que ya ha cerrado un menú no sale además de la vista general.
      if (event.key === 'Escape' && event.defaultPrevented) return;
      // Cualquier tecla salta la llegada, además de hacer lo suyo; en el final
      // del viaje, solo lo salta.
      const playing = isEndingPlaying(tripStore.getState().ending);
      tripStore.getState().arrive();
      if (playing) return;
      const state = tripStore.getState();
      const action = keyAction(event, state);
      if (action === null) return;

      state[action]();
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
      // Mientras el dedo lleva la hoja, sin transiciones (global.css).
      data-viewer
      data-arrival={arrival}
      data-ending={ending ?? undefined}
      data-dragging={sheetDragHeight === null ? undefined : ''}
      className="relative h-full w-full overflow-hidden bg-basalt"
      style={
        layoutCssVars(
          {
            isOverview,
            isPanelOpen,
            isPanelFolded,
            isSheetFull: isSheetFull || (isMobile && covering),
            tripSheet,
            width: viewportWidth,
            cardPhotoHeight: cardGrowth,
            finishButton: isLastStop,
            endSheet: isMobile && isEnding ? endSheetHeight(viewport, { hasPhoto, exits }) : undefined,
            compactTrip: isMobile ? tripCompactHeight({ width: viewportWidth, height: viewport }, hasActionRow, author?.username !== undefined) : undefined,
          },
          sheetDragHeight,
        ) as CSSProperties
      }
    >
      <ShareProvider slug={shareSlug}>
        {/* Delante del mapa: es lo primero que recorre el tabulador. */}
        {isMobile ? (
          <MobileTopBar />
        ) : (
          <>
            <StopPanel distances={distances} editHref={editHref} onDuplicate={onDuplicate} origin={origin} author={author} />
            <DesktopTopBar />
          </>
        )}
        <MapView geometries={geometries} hasActionRow={hasActionRow} endExits={exits} />
        {isMobile && (
          <MobileViewer
            distances={distances}
            editHref={editHref}
            onDuplicate={onDuplicate}
            origin={origin}
            author={author}
            dragHeight={sheetDragHeight}
            onDragHeight={setSheetDragHeight}
          />
        )}
        {isCopy && <CopiedNotice />}
        <OfflineNotice />
        <Gallery />
      </ShareProvider>
    </div>
  );
}
