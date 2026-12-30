import { useCallback, type CSSProperties } from 'react';
import { Arrow } from '@/components/Arrow';
import { ACTIVE_CARD_ID } from '@/components/BottomSheet';
import { StopCardBody } from '@/components/StopCardBody';
import { STOP_TITLE_ID } from '@/components/StopDetail';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useSnapCarousel } from '@/components/useSnapCarousel';
import { useStopSteps } from '@/components/useStopSteps';
import { useCardGrowth } from '@/components/useCardGrowth';
import { useViewportHeight } from '@/components/useIsMobile';
import { isPhotoNear } from '@/lib/carousel';
import { readableTextOn } from '@/lib/color';
import { grownCardHeight } from '@/lib/layout';
import { selectCurrentChapter } from '@/lib/store';

/** Visible solo al recibir el foco: quien desliza no lo necesita. */
const STEP =
  'sr-only focus:not-sr-only focus:absolute focus:-top-14 focus:flex focus:h-11 focus:items-center focus:rounded-full focus:border focus:border-line focus:bg-plate focus:px-4 focus:text-sm focus:font-semibold focus:text-title';

interface StopCarouselProps {
  distances: Record<string, number>;
}

/**
 * Las paradas en móvil, con la hoja recogida: una tarjeta por parada, con
 * *scroll snap* nativo. Deslizar cambia de parada al pararse; tocar la del centro
 * abre la hoja, también recién deslizada, y tocar otra va a ella. Si la parada cambia por otra vía (mapa,
 * teclado, URL), el carrusel se coloca, y ese desplazamiento propio no vuelve a
 * escribir en el store.
 */
export function StopCarousel({ distances }: StopCarouselProps) {
  const tripStore = useTripStoreApi();
  const stops = useTripStore((state) => state.trip.stops);
  const current = useTripStore((state) => state.currentStopIndex);
  const arrival = useTripStore((state) => state.arrival);
  const chapter = useTripStore(selectCurrentChapter);
  const grown = useCardGrowth(useViewportHeight());
  const { back, next, showWholeTrip } = useStopSteps();
  const goTo = useCallback((index: number) => tripStore.getState().goToStop(index), [tripStore]);
  const { scroller, seen, centered, recenter, handlers } = useSnapCarousel(current, goTo);

  const openStory = () => {
    tripStore.getState().openStory();
    // Las tarjetas se van y el foco se iría con ellas: pasa al título del relato.
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus({ preventScroll: true }));
  };

  const press = (index: number) => {
    // Solo se abre la que se ve en el centro: la activa que asoma, primero se centra.
    const open = index === centered();
    if (index !== current) goTo(index);
    else if (!open) recenter();
    if (open) openStory();
  };

  return (
    <nav aria-label="Paradas del viaje" className="absolute inset-x-0 bottom-0 z-[3] h-[calc(var(--sheet-h)+var(--safe-b))] pb-[var(--safe-b)]">
      {back !== null && (
        <button type="button" aria-label={back.label} onClick={back.run} className={`${STEP} focus:left-3`}>
          Anterior
        </button>
      )}
      {next === null ? (
        // En la última, a la vista: no queda tarjeta a la que deslizar.
        <button
          type="button"
          onClick={showWholeTrip}
          className="absolute inset-x-4 top-1 z-[1] flex h-12 cursor-pointer items-center justify-between gap-2 rounded-full px-5 text-base font-semibold"
          style={{ backgroundColor: chapter.color, color: readableTextOn(chapter.color) }}
        >
          Ver el viaje entero
          <Arrow direction="next" size={22} />
        </button>
      ) : (
        <button type="button" aria-label={`Siguiente parada: ${next.name}`} onClick={next.run} className={`${STEP} focus:left-32`}>
          Siguiente
        </button>
      )}

      <div
        ref={scroller}
        data-testid="stop-carousel"
        {...handlers}
        // El relleno deja centrar la primera y la última, y asomar las vecinas.
        // Con una tarjeta crecida, el hueco sobre las demás sigue siendo del mapa.
        className={`flex h-full snap-x snap-mandatory items-end gap-2.5 overflow-x-auto overscroll-x-contain px-[26px] pt-1 pb-5 [scrollbar-width:none] ${
          grown > 0 ? 'pointer-events-none *:pointer-events-auto' : ''
        }`}
      >
        {stops.map((stop, index) => {
          const active = index === current;
          const height = active ? grown : 0;
          return (
            <button
              key={stop.id}
              type="button"
              id={active ? ACTIVE_CARD_ID : undefined}
              // Solo la activa entra en el tabulador; a las demás se llega con
              // «Anterior» y «Siguiente».
              tabIndex={active ? 0 : -1}
              aria-current={active ? 'true' : undefined}
              aria-label={active ? `Abrir el relato de ${stop.name}` : `Ir a ${stop.name}`}
              aria-describedby={`card-${stop.id}`}
              onClick={() => press(index)}
              // La activa, siempre en su capa: si la capa se crea y se destruye con la entrada, Chrome
              // con gráfica alterna fotogramas viejos con los nuevos.
              className={`${active ? 'transform-gpu' : ''} flex w-[calc(100%)] max-w-[420px] shrink-0 cursor-pointer snap-center overflow-hidden rounded-[18px] border border-line bg-plate text-left -outline-offset-2 ${
                height > 0 ? `flex-col ${arrival === 'arriving' ? 'card-grow' : ''}` : 'h-[136px]'
              }`}
              // Lo que crece: desde ahí se descubre (`.card-grow`, global.css).
              style={height > 0 ? ({ height: grownCardHeight(height), '--grow': `${grownCardHeight(height) - 136}px` } as CSSProperties) : undefined}
            >
              <StopCardBody
                stop={stop}
                index={index}
                total={stops.length}
                distance={distances[stop.id]}
                // De camino, la columna de la activa va vacía: la foto llega al llegar.
                showPhoto={isPhotoNear(index, current, seen) && !(active && arrival === 'travelling')}
                grown={height}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
