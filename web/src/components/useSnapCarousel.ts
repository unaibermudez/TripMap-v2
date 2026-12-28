import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { centeredCard, centeredScroll, type CardBox } from '@/lib/carousel';

/** Sin más desplazamiento durante este rato, el dedo ha terminado de deslizar. */
const SETTLE_MS = 120;
/** Saltos más largos que esto van sin animación: pasarían por medio viaje. */
const SMOOTH_MAX_CARDS = 3;

const boxesOf = (scroller: HTMLElement): CardBox[] =>
  Array.from(scroller.children, (child) => {
    const card = child as HTMLElement;
    return { left: card.offsetLeft, width: card.offsetWidth };
  });

/**
 * Una fila de tarjetas con *scroll snap* nativo y una activa. Deslizar la cambia al pararse
 * (`onSettle`); si `current` cambia por otra vía, la fila se coloca, y ese desplazamiento propio no
 * vuelve a llamar a `onSettle`. `seen` es la tarjeta del centro mientras pasa.
 */
export function useSnapCarousel(current: number, onSettle: (index: number) => void) {
  const scroller = useRef<HTMLDivElement>(null);
  // La tarjeta a la que se está yendo por código; `null` si manda el dedo.
  const target = useRef<number | null>(null);
  const touching = useRef(false);
  const timer = useRef<number | undefined>(undefined);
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
    // Ya está (se ha llegado deslizando): no habría `scroll` que lo diera por hecho.
    if (Math.abs(left - element.scrollLeft) < 2) {
      // Salvo que haya en marcha un salto a otra tarjeta: la posición aún no lo cuenta y puede
      // seguir hasta ella pese al `scrollTo`. Con el destino puesto, `settle` la trae de vuelta.
      const jumping = target.current !== null && target.current !== index;
      target.current = jumping ? index : null;
      if (jumping) element.scrollTo({ left, behavior: 'instant' });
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
    latest.current = current;
    place(current, mounted.current);
    mounted.current = true;
    setSeen(current);
  }, [current, place]);

  // Al girar el móvil cambian las medidas: se recoloca sin cambiar de tarjeta.
  useEffect(() => {
    const onResize = () => place(latest.current, false);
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

  const settle = () => {
    if (touching.current) return;
    // Chrome, si se salta con otro desplazamiento en marcha, puede dejar la fila en otro sitio: se
    // repite hasta llegar (`place` suelta el destino cuando está).
    if (target.current !== null) {
      place(target.current, false);
      return;
    }
    onSettle(centered());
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

  return {
    scroller,
    seen,
    handlers: {
      onScroll: () => {
        setSeen(centered());
        scheduleSettle();
      },
      onPointerDown: takeOver,
      onWheel: takeOver,
      onTouchStart: () => {
        takeOver();
        touching.current = true;
      },
      onTouchEnd: release,
      onTouchCancel: release,
    },
  };
}
