/**
 * Si hay red. `navigator.onLine` dice que sí con una cobertura que no lleva a
 * ningún sitio, así que una foto o una tesela que falla es motivo para preguntar
 * a nuestro propio origen: solo si él no contesta es la red. Que falle un host
 * ajeno (caído, o bloqueado por una extensión) no lo es.
 */
import { withBase } from '@/lib/assets';
import type { TripStore } from '@/lib/store';

/** La primera espera antes de volver a preguntar; se dobla hasta `MAX_RETRY_MS`. */
const RETRY_MS = 5000;
const MAX_RETRY_MS = 60_000;
/** Sin respuesta en este tiempo, tampoco hay red. */
const TIMEOUT_MS = 10_000;

export interface ConnectionEnv {
  /** Donde se oyen `online`, `offline`, `visibilitychange` y los errores de carga. */
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  isOnline: () => boolean;
  isHidden: () => boolean;
  /** Falso solo si nuestro origen no llega a contestar. */
  reachesOrigin: () => Promise<boolean>;
}

const browserEnv = (): ConnectionEnv => ({
  target: window,
  isOnline: () => navigator.onLine,
  isHidden: () => document.visibilityState === 'hidden',
  // Un fichero pequeño, sin caché; cualquier código de respuesta vale.
  reachesOrigin: () =>
    fetch(withBase('/favicon-32.png'), { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
      () => true,
      () => false,
    ),
});

/** Mantiene `isOffline` en el store. Devuelve cómo dejar de hacerlo. */
export function watchConnection(store: TripStore, env: ConnectionEnv = browserEnv()): () => void {
  /** Nuestro origen no contestó; mientras, se vuelve a preguntar. */
  let lost = false;
  let delay = RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let stopped = false;

  const publish = () => store.getState().setOffline(!env.isOnline() || lost);

  const check = async (): Promise<void> => {
    if (checking || !env.isOnline()) return;
    clearTimeout(timer);
    checking = true;
    const reached = await env.reachesOrigin();
    checking = false;
    if (stopped) return;
    lost = !reached;
    publish();
    if (!lost) delay = RETRY_MS;
    else if (!env.isHidden()) {
      timer = setTimeout(() => void check(), delay);
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    }
  };

  const retryNow = () => {
    delay = RETRY_MS;
    if (lost) void check();
  };
  const onOnline = () => {
    publish();
    retryNow();
  };
  const onVisibility = () => {
    if (env.isHidden()) clearTimeout(timer);
    else retryNow();
  };

  // Los errores de carga no burbujean: se oyen en la captura, y así valen todas las fotos.
  const onError = (event: Event) => {
    if ((event.target as Partial<Element> | null)?.tagName === 'IMG') void check();
  };

  env.target.addEventListener('online', onOnline);
  env.target.addEventListener('offline', publish);
  env.target.addEventListener('visibilitychange', onVisibility);
  env.target.addEventListener('error', onError, true);
  const unsubscribe = store.subscribe(({ loadFailures }, previous) => {
    if (loadFailures !== previous.loadFailures) void check();
  });
  publish();

  return () => {
    stopped = true;
    clearTimeout(timer);
    env.target.removeEventListener('online', onOnline);
    env.target.removeEventListener('offline', publish);
    env.target.removeEventListener('visibilitychange', onVisibility);
    env.target.removeEventListener('error', onError, true);
    unsubscribe();
  };
}
