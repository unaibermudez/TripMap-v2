import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { snapSheet, viewerHeight, sheetFullHeight, type SheetSize } from '@/lib/layout';
import type { Sample } from '@/lib/photoGestures';
import { dragOwner, releaseVelocity, takes } from '@/lib/sheetDrag';

/** Lo que tiene que moverse el dedo para que un toque cuente como arrastre. */
const DRAG_THRESHOLD_PX = 4;

interface Drag {
  pointerId: number;
  startHeight: number;
  moved: boolean;
  start: Sample;
  samples: Sample[];
}

interface SheetDrag {
  /** La altura de la hoja recogida. */
  closedHeight: number;
  /** Si la hoja aún puede crecer: entonces el contenido la sube en vez de desplazarse. */
  canExpand: boolean;
  /** Altura mientras se arrastra; la guarda `App`, que de ella saca `--sheet-h`. */
  onDragHeight: (height: number | null) => void;
  onSnap: (size: SheetSize) => void;
}

/** La altura que se ve ahora (sin la zona segura), aunque esté a media transición. */
function shownHeight(inside: Element): number {
  const sheet = inside.closest<HTMLElement>('[data-sheet]');
  return sheet === null ? 0 : sheet.offsetHeight - parseFloat(getComputedStyle(sheet).paddingBottom);
}

const sampleOf = (x: number, y: number, time: number): Sample => ({ x, y, time });

/**
 * El arrastre de una hoja, desde la cabecera (`handlers`, Pointer Events) y desde
 * el contenido (`contentRef`): mientras dura, la altura sigue al dedo y al soltar
 * encaja en media, completa o recogida, que es lo único que va al store.
 */
export function useSheetDrag(options: SheetDrag) {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  // Pone o quita la escucha del `touchmove` del contenido, según pueda hacer falta.
  const arm = useRef<(() => void) | null>(null);
  useLayoutEffect(() => arm.current?.(), [options.canExpand]);
  const drag = useRef<Drag | null>(null);
  // El `click` que sigue al `pointerup` de un arrastre con ratón no debe hacer
  // nada. Con el dedo ese `click` no llega, así que se olvida en el siguiente
  // `pointerdown`.
  const swallowClick = useRef(false);

  const begin = (pointerId: number, start: Sample, inside: Element) => {
    drag.current = { pointerId, start, startHeight: shownHeight(inside), moved: false, samples: [start] };
  };

  const heightAt = (current: Drag, y: number): number =>
    Math.min(sheetFullHeight(viewerHeight()), Math.max(0, current.startHeight - (y - current.start.y)));

  const move = (current: Drag, at: Sample) => {
    if (!current.moved) {
      if (Math.abs(at.y - current.start.y) < DRAG_THRESHOLD_PX) return;
      current.moved = true;
    }
    current.samples.push(at);
    if (current.samples.length > 8) current.samples.shift();
    latest.current.onDragHeight(heightAt(current, at.y));
  };

  const end = (current: Drag, at: Sample) => {
    drag.current = null;
    if (!current.moved) return false;
    const { closedHeight, onDragHeight, onSnap } = latest.current;
    onDragHeight(null);
    const speed = releaseVelocity(current.samples, at, current.start.y);
    onSnap(snapSheet(heightAt(current, at.y), viewerHeight(), closedHeight, speed));
    return true;
  };

  // El sistema se ha quedado el gesto (una llamada), o lo que se arrastraba se
  // ha ido: la hoja vuelve a donde estaba.
  const cancel = () => {
    if (drag.current === null) return;
    drag.current = null;
    latest.current.onDragHeight(null);
  };

  useEffect(() => cancel, []);

  // Con `touchmove` y sin `passive`: es la única forma de quitarle el gesto al
  // scroll nativo, y solo si se le quita al primer movimiento. Mientras está
  // puesto, el navegador espera a JavaScript para empezar a desplazar: a mitad
  // del relato y con la hoja completa, que no puede quedarse nada, se quita.
  const contentRef = useCallback((element: HTMLDivElement) => {
    let pending: { id: number; x: number; y: number; scrollTop: number } | null = null;
    let owned: number | null = null;
    const find = (touches: TouchList, id: number) => [...touches].find((touch) => touch.identifier === id);

    const onStart = (event: TouchEvent) => {
      const [touch] = event.changedTouches;
      // Un segundo dedo antes de decidir es un pellizco: no se toca.
      pending =
        event.touches.length === 1 && touch !== undefined
          ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, scrollTop: element.scrollTop }
          : null;
    };
    const onMove = (event: TouchEvent) => {
      if (owned === null) {
        const touch = pending === null ? undefined : find(event.touches, pending.id);
        if (pending === null || touch === undefined) return;
        const { id, x, y, scrollTop } = pending;
        const gesture = { dx: touch.clientX - x, dy: touch.clientY - y, scrollTop, canExpand: latest.current.canExpand };
        const owner = dragOwner(gesture);
        if (owner === 'wait') {
          if (event.cancelable && takes(gesture)) event.preventDefault();
          return;
        }
        pending = null;
        // Si no se puede cancelar, el navegador ya está desplazando.
        if (!event.cancelable || owner === 'native') return;
        owned = id;
        // Desde donde está el dedo: lo recorrido hasta decidir no hace saltar la hoja.
        begin(id, sampleOf(touch.clientX, touch.clientY, event.timeStamp), element);
      }
      if (event.cancelable) event.preventDefault();
      const touch = find(event.changedTouches, owned);
      if (touch !== undefined && drag.current?.pointerId === owned) {
        move(drag.current, sampleOf(touch.clientX, touch.clientY, event.timeStamp));
      }
    };
    let armed = false;
    const sync = () => {
      const needed = owned !== null || latest.current.canExpand || element.scrollTop <= 0;
      if (needed === armed) return;
      armed = needed;
      if (needed) element.addEventListener('touchmove', onMove, { passive: false });
      else element.removeEventListener('touchmove', onMove);
    };
    const onEnd = (event: TouchEvent) => {
      pending = null;
      const touch = owned === null ? undefined : find(event.changedTouches, owned);
      if (touch === undefined) return;
      if (drag.current?.pointerId === owned) end(drag.current, sampleOf(touch.clientX, touch.clientY, event.timeStamp));
      owned = null;
      sync();
    };
    const onCancel = () => {
      pending = null;
      if (owned !== null && drag.current?.pointerId === owned) cancel();
      owned = null;
      sync();
    };

    arm.current = sync;
    sync();
    element.addEventListener('scroll', sync, { passive: true });
    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchend', onEnd);
    element.addEventListener('touchcancel', onCancel);
    return () => {
      onCancel();
      if (arm.current === sync) arm.current = null;
      element.removeEventListener('scroll', sync);
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
      element.removeEventListener('touchend', onEnd);
      element.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      swallowClick.current = false;
      if (!event.isPrimary || event.button !== 0) return;
      // Captura en lo que se ha tocado: el asa está en el borde de la hoja y el
      // primer movimiento ya se sale de ella, y el `click` de un botón sigue
      // llegando al botón.
      (event.target as Element).setPointerCapture(event.pointerId);
      begin(event.pointerId, sampleOf(event.clientX, event.clientY, event.timeStamp), event.currentTarget);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      if (current?.pointerId !== event.pointerId) return;
      const wasMoved = current.moved;
      move(current, sampleOf(event.clientX, event.clientY, event.timeStamp));
      // Al arrastrar, la ficha compacta recoloca sus botones: si el gesto empezó en
      // uno, desaparece, y la captura tiene que estar ya en la cabecera.
      if (!wasMoved && current.moved) event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      if (drag.current?.pointerId !== event.pointerId) return;
      if (end(drag.current, sampleOf(event.clientX, event.clientY, event.timeStamp))) swallowClick.current = true;
    },
    onPointerCancel: cancel,
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      // `detail` 0 es un click de teclado (Intro, espacio): siempre vale.
      if (swallowClick.current && event.detail !== 0) event.stopPropagation();
      swallowClick.current = false;
    },
  };

  return { handlers, contentRef };
}
