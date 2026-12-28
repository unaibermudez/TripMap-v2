import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { reducedMotion } from '@/components/flyPhoto';
import type { Size } from '@/lib/layout';
import {
  clampZoom,
  doubleTapZoom,
  dragMode,
  isDoubleTap,
  NO_ZOOM,
  pageStep,
  pinchOf,
  pinchZoom,
  settle,
  shouldDismiss,
  velocity,
  type DragMode,
  type Pinch,
  type Point,
  type Sample,
  type Zoom,
} from '@/lib/photoGestures';

type Gesture =
  | { kind: 'pinch'; from: Pinch; zoom: Zoom }
  | { kind: 'drag'; mode: DragMode | null; start: Sample; zoom: Zoom; samples: Sample[] };

interface Options {
  /** Cambia con la foto: al cambiar, se vuelve a encajar. */
  photoKey: string;
  view: Size;
  fit: Size;
  hasPrevious: boolean;
  hasNext: boolean;
  onStep: (step: -1 | 1) => void;
  onClose: () => void;
}

const SLIDE_MS = 250;

/**
 * Los gestos del visor de fotos con Pointer Events. Lo que sigue al dedo se
 * escribe en el DOM (la pista, la foto actual y el fondo); a React solo llega
 * lo que cambia la interfaz.
 */
export function usePhotoGestures(
  refs: { track: RefObject<HTMLDivElement | null>; backdrop: RefObject<HTMLDivElement | null> },
  options: Options,
) {
  const { photoKey, view } = options;
  const [controls, setControls] = useState(true);
  /** La foto ampliada: con su clave, al pasar a otra ya no lo está desde el primer pintado. */
  const [zoomedKey, setZoomedKey] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState(false);
  const latest = useRef(options);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const zoom = useRef<Zoom>(NO_ZOOM);
  const lastTap = useRef<Sample | null>(null);
  const tapTimer = useRef(0);
  const slide = useRef<{ timer: number; finish: () => void } | null>(null);

  const current = () => refs.track.current?.querySelector<HTMLElement>('[data-current]') ?? null;

  const applyZoom = (next: Zoom, animate: boolean) => {
    zoom.current = next;
    const box = current();
    if (box === null) return;
    box.style.transition = animate && !reducedMotion() ? 'transform .2s ease-out' : 'none';
    box.style.transform = next === NO_ZOOM ? '' : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
    setZoomedKey(next.scale > 1 ? latest.current.photoKey : null);
  };

  const moveTrack = (x: number, animate: boolean) => {
    const track = refs.track.current;
    if (track === null) return;
    track.style.transition = animate && !reducedMotion() ? 'transform .24s cubic-bezier(.2,.8,.2,1)' : 'none';
    track.style.transform = x === 0 ? '' : `translateX(${x}px)`;
  };

  /** Deshace lo que mueve el arrastre hacia abajo. */
  const resetDismiss = (animate: boolean) => {
    const box = current();
    if (box !== null) {
      box.style.transition = animate && !reducedMotion() ? 'translate .2s ease-out, scale .2s ease-out' : 'none';
      box.style.translate = '';
      box.style.scale = '';
    }
    if (refs.backdrop.current !== null) refs.backdrop.current.style.opacity = '';
    setDismissing(false);
  };

  const finishSlide = () => {
    const pending = slide.current;
    if (pending === null) return;
    slide.current = null;
    window.clearTimeout(pending.timer);
    pending.finish();
  };

  const slideTo = (step: -1 | 1) => {
    const { onStep } = latest.current;
    if (reducedMotion()) {
      moveTrack(0, false);
      onStep(step);
      return;
    }
    moveTrack(-step * latest.current.view.width, true);
    // Con `flushSync`, la pista vuelve a su sitio en el mismo fotograma en que cambia la foto.
    const finish = () => flushSync(() => onStep(step));
    slide.current = { finish, timer: window.setTimeout(finishSlide, SLIDE_MS) };
  };

  const forget = () => {
    pointers.current.clear();
    gesture.current = null;
    window.clearTimeout(tapTimer.current);
    lastTap.current = null;
  };

  useLayoutEffect(() => {
    latest.current = options;
  });

  // Otra foto, u otra ventana (un giro): nada de lo que hubiera a medias sigue valiendo.
  useLayoutEffect(() => {
    if (slide.current !== null) window.clearTimeout(slide.current.timer);
    slide.current = null;
    forget();
    moveTrack(0, false);
    // Todas las cajas: la que se deja sigue montada de vecina, con lo que se le hubiera puesto.
    for (const box of refs.track.current?.querySelectorAll<HTMLElement>('[data-slide]') ?? []) {
      Object.assign(box.style, { transition: 'none', transform: '', translate: '', scale: '' });
    }
    // Si el zoom los había escondido, que no se queden así.
    if (zoom.current.scale > 1) setControls(true);
    resetDismiss(false);
    applyZoom(NO_ZOOM, false);
  }, [photoKey, view.width, view.height]);

  useEffect(
    () => () => {
      window.clearTimeout(tapTimer.current);
      if (slide.current !== null) window.clearTimeout(slide.current.timer);
    },
    [],
  );

  const local = (event: PointerEvent): Sample => ({
    x: event.clientX - view.width / 2,
    y: event.clientY - view.height / 2,
    // La hora del gesto, no la de atenderlo: con el hilo ocupado, un doble toque pasaría por dos sueltos.
    time: event.timeStamp,
  });

  const startDrag = (at: Point, time: number, mode: DragMode | null) => {
    const start = { x: at.x, y: at.y, time };
    gesture.current = { kind: 'drag', mode, start, zoom: zoom.current, samples: [start] };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest('button, a') !== null) return;
    event.preventDefault();
    // Un dedo primario nuevo: lo que quedara de antes es un evento perdido.
    if (event.isPrimary) pointers.current.clear();
    finishSlide();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // El puntero ya no existe: su `pointercancel` lo limpia.
    }
    const at = local(event);
    pointers.current.set(event.pointerId, at);
    const [first, second] = [...pointers.current.values()];
    if (first === undefined || second === undefined) return startDrag(at, at.time, null);
    window.clearTimeout(tapTimer.current);
    lastTap.current = null;
    moveTrack(0, false);
    resetDismiss(false);
    gesture.current = { kind: 'pinch', from: pinchOf(first, second), zoom: zoom.current };
  };

  const onPointerMove = (event: PointerEvent) => {
    const active = gesture.current;
    if (!pointers.current.has(event.pointerId) || active === null) return;
    const at = local(event);
    pointers.current.set(event.pointerId, at);

    if (active.kind === 'pinch') {
      const [first, second] = [...pointers.current.values()];
      if (first === undefined || second === undefined) return;
      applyZoom(pinchZoom(active.zoom, active.from, pinchOf(first, second)), false);
      setControls(zoom.current.scale <= 1);
      return;
    }

    const dx = at.x - active.start.x;
    const dy = at.y - active.start.y;
    if (active.mode === null) {
      active.mode = dragMode(dx, dy, zoom.current.scale > 1);
      if (active.mode === null) return;
      window.clearTimeout(tapTimer.current);
      lastTap.current = null;
    }
    active.samples.push(at);
    if (active.samples.length > 8) active.samples.shift();

    const { fit, hasPrevious, hasNext } = latest.current;
    if (active.mode === 'pan') {
      const { scale, x, y } = active.zoom;
      applyZoom(clampZoom({ scale, x: x + dx, y: y + dy }, fit, view), false);
    } else if (active.mode === 'page') {
      // En los extremos la foto se resiste.
      const isEdge = dx > 0 ? !hasPrevious : !hasNext;
      moveTrack(isEdge ? dx * 0.3 : dx, false);
    } else if (active.mode === 'dismiss') {
      const box = current();
      if (box !== null) {
        box.style.transition = 'none';
        box.style.translate = `${dx}px ${Math.max(0, dy)}px`;
        box.style.scale = String(Math.max(0.6, Math.min(1, 1 - dy / (view.height * 1.4))));
      }
      if (refs.backdrop.current !== null) {
        refs.backdrop.current.style.opacity = String(Math.max(0.15, Math.min(1, 1 - dy / 400)));
      }
      setDismissing(true);
    }
  };

  const release = (event: PointerEvent, cancelled: boolean) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const active = gesture.current;
    if (active === null) return;
    const { fit, hasPrevious, hasNext, onClose } = latest.current;

    if (active.kind === 'pinch') {
      const [first, second] = [...pointers.current.values()];
      // Quedan dos (había un tercero): se sigue pellizcando desde aquí.
      if (first !== undefined && second !== undefined) {
        gesture.current = { kind: 'pinch', from: pinchOf(first, second), zoom: zoom.current };
        return;
      }
      applyZoom(settle(zoom.current, fit, view), true);
      setControls(zoom.current.scale <= 1);
      gesture.current = null;
      if (first !== undefined) startDrag(first, event.timeStamp, zoom.current.scale > 1 ? 'pan' : 'none');
      return;
    }

    gesture.current = null;
    const at = local(event);
    const dx = at.x - active.start.x;
    const dy = at.y - active.start.y;
    const speed = velocity(active.samples, at);

    if (active.mode === 'page') {
      const step = cancelled ? 0 : pageStep(dx, speed.x, view.width);
      if ((step === -1 && hasPrevious) || (step === 1 && hasNext)) slideTo(step);
      else {
        moveTrack(0, true);
        // Deslizar más allá de la última enseña «Siguiente».
        if (step === 1) setControls(true);
      }
    } else if (active.mode === 'dismiss') {
      if (!cancelled && shouldDismiss(dy, speed.y)) onClose();
      else resetDismiss(true);
    } else if (active.mode === null && !cancelled && at.time - active.start.time < 500) {
      window.clearTimeout(tapTimer.current);
      if (isDoubleTap(lastTap.current, at)) {
        lastTap.current = null;
        applyZoom(doubleTapZoom(zoom.current, at, fit, view), true);
        setControls(zoom.current.scale <= 1);
      } else {
        lastTap.current = at;
        // Espera por si es el primero de dos.
        tapTimer.current = window.setTimeout(() => setControls((shown) => !shown), 300);
      }
    }
  };

  return {
    controls: controls && !dismissing,
    zoomed: zoomedKey === photoKey,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: PointerEvent) => release(event, false),
      onPointerCancel: (event: PointerEvent) => release(event, true),
      // Tras un `pointerup` ya no está; si llega sin él, el evento se ha perdido.
      onLostPointerCapture: (event: PointerEvent) => release(event, true),
    },
  };
}
