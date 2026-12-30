import type { Clock } from '@/lib/autosave';

/** El servidor calcula las distancias en una cola: se preguntan unas pocas veces, cada vez más espaciadas. */
export const LEGS_DELAYS = [2000, 4000, 8000, 15_000, 30_000] as const;

interface LegsPollOptions {
  /** Lee las distancias y dice si ya están todas. No lanza. */
  read: (isCurrent: () => boolean) => Promise<boolean>;
  clock: Clock;
}

/** El sondeo de las distancias tras guardar la ruta. Empezar otra vez descarta el anterior. */
export function createLegsPoll({ read, clock }: LegsPollOptions): { start: () => void; stop: () => void } {
  let round = 0;
  let cancel: (() => void) | null = null;

  const stop = () => {
    round += 1;
    cancel?.();
    cancel = null;
  };

  const wait = (attempt: number, own: number) => {
    const delay = LEGS_DELAYS[attempt];
    if (delay === undefined) return;
    cancel = clock.after(delay, () => {
      cancel = null;
      void read(() => own === round).then((complete) => {
        if (!complete && own === round) wait(attempt + 1, own);
      });
    });
  };

  return {
    start: () => {
      stop();
      wait(0, round);
    },
    stop,
  };
}
