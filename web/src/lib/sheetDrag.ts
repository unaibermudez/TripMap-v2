import { velocity, type Sample } from '@/lib/photoGestures';

/** Lo que hay que recorrer para que la velocidad cuente: un toque que tiembla no lanza la hoja. */
const FLING_MIN_PX = 24;

interface ContentGesture {
  dx: number;
  dy: number;
  /** La hoja aún puede crecer. */
  canExpand: boolean;
  /** El scroll del contenido al empezar el gesto. */
  scrollTop: number;
}

/**
 * De quién es un arrastre que empieza sobre el contenido de la hoja: de la hoja
 * (hacia arriba si puede crecer, hacia abajo con el scroll arriba del todo) o
 * del navegador (lo horizontal y el scroll). Se decide una vez por gesto.
 */
export function dragOwner({ dx, dy, canExpand, scrollTop }: ContentGesture): 'sheet' | 'native' {
  if (Math.abs(dx) >= Math.abs(dy)) return 'native';
  const takes = dy < 0 ? canExpand : scrollTop <= 0;
  return takes ? 'sheet' : 'native';
}

/** La velocidad con la que se suelta la hoja, en px/ms y positiva hacia arriba. */
export function releaseVelocity(samples: readonly Sample[], end: Sample, startY: number): number {
  if (Math.abs(end.y - startY) < FLING_MIN_PX) return 0;
  return 0 - velocity(samples, end).y;
}

/** La foto de la tira que queda más cerca de por donde va el scroll. */
export function nearestSlide(scrollLeft: number, offsets: readonly number[]): number {
  let nearest = 0;
  offsets.forEach((offset, index) => {
    if (Math.abs(offset - scrollLeft) < Math.abs((offsets[nearest] ?? 0) - scrollLeft)) nearest = index;
  });
  return nearest;
}
