import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TouchEvent, type UIEvent, type WheelEvent } from 'react';
import { centeredCard, centeredScroll, type CardBox } from '@/lib/carousel';

/** Sin más desplazamiento durante este rato, el dedo ha terminado de deslizar. */
const SETTLE_MS = 120;
/** Saltos más largos que esto van sin animación: pasarían por medio viaje. */
const SMOOTH_MAX_CARDS = 3;
/** Menos recorrido que esto es un toque, no un arrastre. */
const SWIPE_PX = 5;

const boxesOf = (scroller: HTMLElement): CardBox[] =>
  Array.from(scroller.children, (child) => {
    const card = child as HTMLElement;
    return { left: card.offsetLeft, width: card.offsetWidth };
  });

/**
 * Una fila de tarjetas con *scroll snap* nativo y una activa. Deslizar la cambia al pararse
 * (`onSettle`); si `current` cambia por otra vía, la fila se coloca. Solo elige lo que ha movido la
 * persona (arrastre horizontal, rueda o flechas): cualquier otro desplazamiento vuelve a la activa.
 * `seen` es la tarjeta del centro mientras pasa. `centered` la mide al momento: quien toca justo
 * después de deslizar toca la que ve en el centro, aunque aún no sea la activa. `recenter` devuelve
 * al centro la activa que solo asoma.
 */
export function useSnapCarousel(current: number, onSettle: (index: number) => void) {
  const scroller = useRef<HTMLDivElement>(null);
  const byHand = useRef(false);
  // Dónde empezó el toque; `null` sin dedo encima.
  const touch = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // La última elegida deslizando: que `current` llegue a ella no es un cambio por otra vía.
  const chosen = useRef<number | null>(null);
  const mounted = useRef(false);
  const latest = useRef(current);
  const [seen, setSeen] = useState(current);

  const place = useCallback((index: number, animate: boolean) => {
    const element = scroller.current;
    if (element === null) return;
    const boxes = boxesOf(element);
    const box = boxes[index];
    if (box === undefined) return;
    // Sin pasar del final: si no, a la última no se llegaría nunca.
    const left = Math.min(centeredScroll(box, element.clientWidth), element.scrollWidth - element.clientWidth);
    const from = centeredCard(boxes, element.scrollLeft, element.clientWidth);
    const smooth =
      animate &&
      Math.abs(left - element.scrollLeft) >= 2 &&
      Math.abs(index - from) <= SMOOTH_MAX_CARDS &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Aunque parezca que ya está: la posición puede no contar aún un salto en marcha.
    element.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  useLayoutEffect(() => {
    latest.current = current;
    if (current !== chosen.current) byHand.current = false;
    chosen.current = null;
    place(current, mounted.current);
    mounted.current = true;
    setSeen(current);
  }, [current, place]);

  // Al girar el móvil cambian las medidas: se recoloca sin cambiar de tarjeta. A medio deslizar no:
  // manda la persona (en el móvil, la barra del navegador también cambia el alto).
  useEffect(() => {
    const onResize = () => {
      if (!byHand.current || (touch.current === null && timer.current === undefined)) place(latest.current, false);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer.current);
    };
  }, [place]);

  const centered = (): number => {
    const element = scroller.current;
    return element === null ? current : centeredCard(boxesOf(element), element.scrollLeft, element.clientWidth);
  };

  const recenter = () => {
    byHand.current = false;
    place(latest.current, true);
  };

  const settle = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    // Oculto (la portada de móvil en una ventana ancha) no hay tarjeta a la vista que elegir.
    if (touch.current !== null || scroller.current?.clientWidth === 0) return;
    // También lo de un salto que Chrome deja a medias o en otro sitio: se repite hasta llegar.
    if (!byHand.current) {
      place(latest.current, false);
      return;
    }
    const index = centered();
    if (index === latest.current) return;
    chosen.current = index;
    onSettle(index);
  };

  const scheduleSettle = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(settle, SETTLE_MS);
  };

  const release = () => {
    touch.current = null;
    scheduleSettle();
  };

  return {
    scroller,
    seen,
    centered,
    recenter,
    handlers: {
      onScroll: () => {
        setSeen(centered());
        scheduleSettle();
      },
      // Donde existe (Safari desde la 26.2) avisa antes que el temporizador, que se queda para los demás.
      onScrollEnd: (event: UIEvent) => {
        if (event.target === scroller.current && timer.current !== undefined) settle();
      },
      onWheel: (event: WheelEvent) => {
        if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) byHand.current = true;
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') byHand.current = true;
      },
      onTouchStart: (event: TouchEvent) => {
        const finger = event.touches[0];
        if (finger !== undefined) touch.current = { x: finger.clientX, y: finger.clientY };
      },
      onTouchMove: (event: TouchEvent) => {
        const finger = event.touches[0];
        if (finger === undefined || touch.current === null) return;
        const dx = Math.abs(finger.clientX - touch.current.x);
        if (dx > SWIPE_PX && dx > Math.abs(finger.clientY - touch.current.y)) byHand.current = true;
      },
      onTouchEnd: release,
      onTouchCancel: release,
    },
  };
}
