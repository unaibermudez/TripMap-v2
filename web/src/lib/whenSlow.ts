/** Avisa si `work` tarda más de `ms`; si acaba antes, no. */
export function whenSlow<T>(work: Promise<T>, ms: number, onSlow: () => void): Promise<T> {
  const timer = setTimeout(onSlow, ms);
  return work.finally(() => clearTimeout(timer));
}
