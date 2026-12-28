export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const DURATION = 220;
export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * La foto «volando» de una caja a otra: una copia que se quita al llegar, o al
 * llamar a lo que devuelve. Sin destino, se funde donde está. `done` se llama
 * en los dos casos.
 */
export function flyPhoto(host: Element, src: string, from: Box, to: Box | null, done: () => void = () => {}): () => void {
  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.setAttribute('aria-hidden', 'true');
  image.dataset.flying = '';
  image.className = 'pointer-events-none fixed z-20 object-cover';
  host.append(image);
  const frame = ({ left, top, width, height }: Box) => ({
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  const animation = image.animate(
    [{ ...frame(from), opacity: 1 }, { ...frame(to ?? from), opacity: to === null ? 0 : 1 }],
    { duration: DURATION, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
  );
  const finish = () => {
    image.remove();
    done();
  };
  animation.onfinish = finish;
  return finish;
}
