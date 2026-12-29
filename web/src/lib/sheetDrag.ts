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

/** Lo que se acumula antes de decidir: el primer píxel de un dedo no dice hacia dónde va. */
const DECIDE_PX = 8;

/**
 * Si la hoja puede quedarse con un arrastre en esta dirección. Mientras se
 * decide, es lo que dice si hay que cancelar el `touchmove`: iOS no deja parar el
 * scroll nativo si el primero no se cancela, y cancelado tampoco empieza después,
 * así que solo se retiene lo que de momento apunta a la hoja. Lo horizontal pasa,
 * para no bloquear la tira de fotos.
 */
export function takes({ dx, dy, canExpand, scrollTop }: ContentGesture): boolean {
  if (Math.abs(dx) >= Math.abs(dy)) return false;
  return dy < 0 ? canExpand : scrollTop <= 0;
}

/**
 * De quién es un arrastre que empieza sobre el contenido de la hoja: de la hoja
 * (hacia arriba si puede crecer, hacia abajo con el scroll arriba del todo) o
 * del navegador (lo horizontal y el scroll). Se decide una vez por gesto, por el
 * sentido que domina cuando ya se ha movido lo bastante.
 */
export function dragOwner(gesture: ContentGesture): 'sheet' | 'native' | 'wait' {
  if (Math.hypot(gesture.dx, gesture.dy) < DECIDE_PX) return 'wait';
  return takes(gesture) ? 'sheet' : 'native';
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
