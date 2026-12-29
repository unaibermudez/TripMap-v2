import { GRABBER, GRABBER_BAR, SHEET } from '@/components/BottomSheet';
import { TRIP_TITLE_ID, TripActions, TripActionsNote, TripDetails, TripHeading, type TripOrigin } from '@/components/TripOverview';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { useSheetDrag } from '@/components/useSheetDrag';
import {
  isCompactRow,
  TRIP_PEEK_HEIGHT,
  tripCompactHeight,
  type TripSheetSize,
} from '@/lib/layout';

const CONTENT_ID = 'trip-sheet-content';

interface TripSheetProps {
  editHref?: string | undefined;
  onDuplicate?: (() => void) | undefined;
  origin?: TripOrigin;
  /** La altura mientras se arrastra, o `null`. */
  dragHeight: number | null;
  onDragHeight: (height: number | null) => void;
}

/**
 * La portada y la vista general en móvil: una hoja recogida, a media altura o
 * completa con qué viaje es, por dónde seguir y sus paradas por día. En una
 * ventana baja abre compacta (título, resumen y acciones) y el asa la despliega.
 */
export function TripSheet({ editHref, onDuplicate, origin, dragHeight, onDragHeight }: TripSheetProps) {
  const tripStore = useTripStoreApi();
  const stored = useTripStore((state) => state.tripSheet);
  const viewport = useViewportHeight();
  const width = useViewportWidth();

  // Sin sitio para la media, la recogida y la media son la compacta.
  const compactHeight = tripCompactHeight({ width, height: viewport });
  const size: TripSheetSize = compactHeight !== undefined && stored !== 'full' ? 'half' : stored;
  const isFull = size === 'full';
  const isPeek = size === 'peek' && dragHeight === null;
  // Mientras se arrastra ya se ve lo que se va a desplegar.
  const isCompact = compactHeight !== undefined && !isFull && dragHeight === null;
  const inRow = isCompact && isCompactRow({ width, height: viewport });

  const { handlers, contentRef } = useSheetDrag({
    canExpand: !isFull,
    closedHeight: compactHeight ?? TRIP_PEEK_HEIGHT,
    onDragHeight,
    onSnap: (next) => {
      const closed: TripSheetSize = compactHeight === undefined ? 'peek' : 'half';
      tripStore.getState().setTripSheet(next === 'closed' ? closed : next);
    },
  });

  const toggle = () => {
    let next: TripSheetSize;
    if (isFull) next = 'half';
    else next = size === 'peek' ? 'half' : 'full';
    tripStore.getState().setTripSheet(next);
  };

  const actions = (
    <div
      // En la fila van por delante de la zona de toque del asa, que baja sobre ellas.
      className={`flex gap-2.5 max-[340px]:gap-2 ${inRow ? 'relative min-w-0 shrink-0 pr-4' : `px-4 pt-1 ${isCompact ? '' : 'flex-wrap'}`}`}
    >
      <TripActions
        editHref={editHref}
        onDuplicate={onDuplicate}
        resumeClassName={inRow ? 'max-w-[240px]' : ''}
        compact={isCompact}
      />
    </div>
  );

  return (
    <section data-sheet aria-labelledby={TRIP_TITLE_ID} className={SHEET}>
      <div
        {...handlers}
        // Recogida, cualquier punto de la cabecera la sube; el asa ya lo hace con teclado.
        onClick={(event) => {
          if (size === 'peek' && (event.target as Element).closest('button, a') === null) {
            tripStore.getState().setTripSheet('half');
          }
        }}
        className="shrink-0 cursor-grab touch-none select-none"
      >
        <button
          type="button"
          aria-expanded={isFull}
          aria-controls={CONTENT_ID}
          aria-label={isFull ? 'Reducir la ficha del viaje' : 'Ampliar la ficha del viaje'}
          onClick={toggle}
          className={GRABBER}
        >
          <span className={GRABBER_BAR} />
        </button>
        <div className={inRow ? 'flex items-center gap-3' : ''}>
          <div className={`min-w-0 px-4 ${inRow ? 'flex-1' : 'pb-2'}`}>
            <TripHeading
              titleClassName={isPeek || isCompact ? 'truncate' : 'line-clamp-2'}
              summaryClassName={isPeek || isCompact ? 'truncate' : undefined}
              origin={origin}
            />
          </div>
          {inRow && actions}
        </div>
      </div>

      <div
        ref={contentRef}
        id={CONTENT_ID}
        className={`thin-scroll min-h-0 flex-1 ${isCompact ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain pb-4'} ${isPeek ? 'invisible' : ''}`}
      >
        {!inRow && actions}
        {/* Compacta, lo demás no cabe: no se pinta a medias. */}
        {!isCompact && (
          <>
            <TripActionsNote origin={origin} />
            <TripDetails />
          </>
        )}
      </div>
    </section>
  );
}
