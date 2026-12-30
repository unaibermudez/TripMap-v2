/** El reloj, inyectado para probar las esperas sin esperar. */
export interface Clock {
  now: () => number;
  /** Programa `run` y devuelve cómo cancelarlo. */
  after: (ms: number, run: () => void) => () => void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

/** Cuánto se espera desde el último cambio. */
export const IDLE_MS = 1500;
/** Escribiendo sin parar, cuánto se tarda como mucho en guardar. */
export const MAX_WAIT_MS = 10_000;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;
/** Vaciar lo pendiente guarda también lo escrito mientras tanto, pero no persigue a quien no para de escribir. */
const MAX_DRAIN = 5;

/** La espera antes del reintento número `failures`: 2 s, 4 s, 8 s… hasta un minuto. */
export function retryDelay(failures: number): number {
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (failures - 1));
}

/** Cómo acaba un guardado: respondido (bien o mal), o sin respuesta útil y hay que repetirlo. */
export type Attempt = { kind: 'done' } | { kind: 'retry'; afterMs: number | null };

interface AutosaveOptions {
  /** Hay algo que se puede enviar ahora. */
  pending: () => boolean;
  /** Un guardado. No lanza: un fallo de red es `retry`. */
  attempt: () => Promise<Attempt>;
  clock: Clock;
}

export interface Autosave {
  /** Algo ha cambiado: guarda cuando pare de cambiar. */
  touch: () => void;
  /** Guarda ya lo pendiente y termina cuando no queda nada o no se ha podido. */
  flush: () => Promise<void>;
  /** Ejecuta `run` sin guardados en vuelo, con lo pendiente ya guardado si se ha podido. */
  exclusive: <T>(run: () => Promise<T>) => Promise<T>;
  /** Lo mismo sin guardar antes: para salir de un conflicto. */
  lock: <T>(run: () => Promise<T>) => Promise<T>;
  /** Reintenta sin esperar a que toque; `false` si el servidor ha pedido más tiempo. */
  retry: () => boolean;
  /** Empieza a trabajar; devuelve cómo pararlo, sin temporizadores vivos. */
  connect: () => () => void;
}

/**
 * Cuándo se guarda. Todo lo que comparte la versión del viaje pasa por una
 * cola, así que nunca hay dos peticiones que se la quiten la una a la otra.
 */
export function createAutosave({ pending, attempt, clock }: AutosaveOptions): Autosave {
  let queue: Promise<unknown> = Promise.resolve();
  let connected = true;
  let cancelIdle: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;
  let changedAt: number | null = null;
  let failures = 0;
  /** El servidor ha pedido no volver antes. */
  let notBefore = 0;

  const stopIdle = () => {
    cancelIdle?.();
    cancelIdle = null;
  };
  const stopRetry = () => {
    cancelRetry?.();
    cancelRetry = null;
  };

  const touch = () => {
    if (!connected) return;
    if (!pending()) {
      stopIdle();
      // Ya no hay nada que reintentar: lo próximo que se escriba no tiene por qué esperar a ese reintento.
      stopRetry();
      changedAt = null;
      return;
    }
    // Con un reintento programado, lo nuevo irá en él.
    if (cancelRetry !== null) return;
    stopIdle();
    const now = clock.now();
    changedAt ??= now;
    cancelIdle = clock.after(Math.max(0, notBefore - now, Math.min(IDLE_MS, changedAt + MAX_WAIT_MS - now)), () => {
      cancelIdle = null;
      void lock(save);
    });
  };

  /** Un guardado dentro de la cola; dice si se puede seguir. */
  const save = async (): Promise<boolean> => {
    stopIdle();
    changedAt = null;
    if (!pending() || clock.now() < notBefore) return false;
    stopRetry();
    const result = await attempt();
    if (result.kind === 'done') {
      failures = 0;
      return true;
    }
    failures += 1;
    const wait = result.afterMs ?? retryDelay(failures);
    if (result.afterMs !== null) notBefore = clock.now() + wait;
    if (connected) {
      cancelRetry = clock.after(wait, () => {
        cancelRetry = null;
        void lock(save);
      });
    }
    return false;
  };

  const drain = async () => {
    for (let i = 0; i < MAX_DRAIN; i++) if (!(await save())) return;
  };

  const lock = <T,>(run: () => Promise<T>): Promise<T> => {
    const result = queue.then(run).finally(() => {
      // Lo que ha quedado pendiente (lo escrito mientras tanto) entra en el siguiente.
      if (cancelIdle === null) touch();
    });
    queue = result.catch(() => undefined);
    return result;
  };

  const retry = () => {
    if (clock.now() < notBefore) return false;
    failures = 0;
    stopRetry();
    void lock(save);
    return true;
  };

  return {
    touch,
    flush: () => lock(drain),
    exclusive: (run) =>
      lock(async () => {
        await drain();
        return run();
      }),
    lock,
    retry,
    connect: () => {
      connected = true;
      touch();
      const onOnline = () => {
        if (cancelRetry !== null) retry();
      };
      globalThis.window?.addEventListener('online', onOnline);
      return () => {
        connected = false;
        stopIdle();
        stopRetry();
        globalThis.window?.removeEventListener('online', onOnline);
      };
    },
  };
}
