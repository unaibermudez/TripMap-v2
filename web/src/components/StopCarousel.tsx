import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ACTIVE_CARD_ID } from '@/components/BottomSheet';
import { STOP_TITLE_ID } from '@/components/StopDetail';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useStopSteps } from '@/components/useStopSteps';
import { withBase } from '@/lib/assets';
import { centeredCard, centeredScroll, isPhotoNear, type CardBox } from '@/lib/carousel';
import { arrivalSummary, cardEyebrow } from '@/lib/panelText';
import { thumbSrc } from '@/lib/photos';

/** Sin más desplazamiento durante este rato, el dedo ha terminado de deslizar. */
const SETTLE_MS = 120;
/** Saltos más largos que esto van sin animación: pasarían por medio viaje. */
const SMOOTH_MAX_CARDS = 3;

/** Visible solo al recibir el foco: quien desliza no lo necesita. */
const STEP =
  'sr-only focus:not-sr-only focus:absolute focus:-top-14 focus:flex focus:h-11 focus:items-center focus:rounded-full focus:border focus:border-line focus:bg-plate focus:px-4 focus:text-sm focus:font-semibold focus:text-title';

const boxesOf = (scroller: HTMLElement): CardBox[] =>
  Array.from(scroller.children, (child) => {
    const card = child as HTMLElement;
    return { left: card.offsetLeft, width: card.offsetWidth };
  });

interface StopCarouselProps {
  distances: Record<string, number>;
}

/**
 * Las paradas en móvil, con la hoja recogida: una tarjeta por parada, con
 * *scroll snap* nativo. Deslizar cambia de parada al pararse; tocar la activa
 * abre la hoja y tocar otra va a ella. Si la parada cambia por otra vía (mapa,
 * teclado, URL), el carrusel se coloca, y ese desplazamiento propio no vuelve a
 * escribir en el store.
 */
export function StopCarousel({ distances }: StopCarouselProps) {
  const tripStore = useTripStoreApi();
  const stops = useTripStore((state) => state.trip.stops);
  const current = useTripStore((state) => state.currentStopIndex);
  const { back, next, showWholeTrip } = useStopSteps();
  const scroller = useRef<HTMLDivElement>(null);
  // La tarjeta a la que se está yendo por código; `null` si manda el dedo.
  const target = useRef<number | null>(null);
  const touching = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  // La tarjeta que hay en el centro ahora, para cargar su foto mientras pasa.
  const [seen, setSeen] = useState(current);

  const place = useCallback((index: number, animate: boolean) => {
    const element = scroller.current;
    if (element === null) return;
    const boxes = boxesOf(element);
    const box = boxes[index];
    if (box === undefined) return;
    // Sin pasar del final: si no, a la última no se llegaría nunca.
    const left = Math.min(centeredScroll(box, element.clientWidth), element.scrollWidth - element.clientWidth);
    // Ya está (se ha llegado deslizando): no habría `scroll` que lo diera por hecho.
    if (Math.abs(left - element.scrollLeft) < 2) {
      target.current = null;
      return;
    }
    const from = centeredCard(boxes, element.scrollLeft, element.clientWidth);
    const smooth =
      animate &&
      Math.abs(index - from) <= SMOOTH_MAX_CARDS &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.current = index;
    element.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  useLayoutEffect(() => {
    place(current, mounted.current);
    mounted.current = true;
    setSeen(current);
  }, [current, place]);

  // Al girar el móvil cambian las medidas: se recoloca sin cambiar de parada.
  useEffect(() => {
    const onResize = () => place(tripStore.getState().currentStopIndex, false);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer.current);
    };
  }, [place, tripStore]);

  const centered = (): number => {
    const element = scroller.current;
    return element === null ? current : centeredCard(boxesOf(element), element.scrollLeft, element.clientWidth);
  };

  const settle = () => {
    if (touching.current) return;
    // Chrome, si se salta con otro desplazamiento en marcha, puede dejar la fila en otro sitio: se
    // repite hasta llegar (`place` suelta el destino cuando está).
    if (target.current !== null) {
      place(target.current, false);
      return;
    }
    tripStore.getState().goToStop(centered());
  };

  const scheduleSettle = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(settle, SETTLE_MS);
  };

  // En cuanto alguien toca, el desplazamiento es suyo.
  const takeOver = () => {
    target.current = null;
  };

  const release = () => {
    touching.current = false;
    scheduleSettle();
  };

  const openStory = () => {
    tripStore.getState().openStory();
    // Las tarjetas se van y el foco se iría con ellas: pasa al título del relato.
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus({ preventScroll: true }));
  };

  return (
    <nav aria-label="Paradas del viaje" className="absolute inset-x-0 bottom-0 z-[3] h-[calc(var(--sheet-h)+var(--safe-b))] pb-[var(--safe-b)]">
      {back !== null && (
        <button type="button" aria-label={back.label} onClick={back.run} className={`${STEP} focus:left-3`}>
          Anterior
        </button>
      )}
      <button
        type="button"
        {...(next === null ? {} : { 'aria-label': `Siguiente parada: ${next.name}` })}
        onClick={next === null ? showWholeTrip : next.run}
        className={`${STEP} focus:left-32`}
      >
        {next === null ? 'Ver el viaje entero' : 'Siguiente'}
      </button>

      <div
        ref={scroller}
        data-testid="stop-carousel"
        onScroll={() => {
          setSeen(centered());
          scheduleSettle();
        }}
        onPointerDown={takeOver}
        onWheel={takeOver}
        onTouchStart={() => {
          takeOver();
          touching.current = true;
        }}
        onTouchEnd={release}
        onTouchCancel={release}
        // El relleno deja centrar la primera y la última, y asomar las vecinas.
        className="flex h-full snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain px-[26px] pt-1 pb-5 [scrollbar-width:none]"
      >
        {stops.map((stop, index) => {
          const active = index === current;
          const photo = stop.photos[0];
          const arrival = arrivalSummary(index, stop.arrivalMode, distances[stop.id]);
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
              onClick={() => (active ? openStory() : tripStore.getState().goToStop(index))}
              className="flex h-[136px] w-[calc(100%)] max-w-[420px] shrink-0 cursor-pointer snap-center overflow-hidden rounded-[18px] border border-line bg-plate text-left -outline-offset-2"
            >
              {photo !== undefined && (
                <span className="h-full w-[118px] shrink-0 bg-raised-2 max-[380px]:w-[100px]">
                  {isPhotoNear(index, current, seen) && (
                    <img
                      src={withBase(thumbSrc(photo.src))}
                      alt=""
                      decoding="async"
                      draggable={false}
                      className="block size-full object-cover"
                      style={{ objectPosition: photo.focus }}
                    />
                  )}
                </span>
              )}
              <span id={`card-${stop.id}`} className="flex min-w-0 flex-1 flex-col gap-[3px] px-3.5 py-[13px]">
                <span className="text-[13px] leading-[18px] text-secondary">{cardEyebrow(stop, index, stops.length)}</span>
                <span className="truncate font-serif text-[21px] leading-[25px] font-medium text-title">{stop.name}</span>
                <span className="line-clamp-2 h-10 text-[15px] leading-5 text-ui">{stop.title}</span>
                <span className="truncate text-[13px] leading-[18px] text-secondary">{arrival}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
