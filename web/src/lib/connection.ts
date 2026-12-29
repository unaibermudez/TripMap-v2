/**
 * Si hay red. `navigator.onLine` dice que sí con una cobertura que no lleva a
 * ningún sitio, así que también cuentan las fotos y las teselas que fallan: se
 * vuelve a preguntar por ellas y, si el servidor contesta lo que sea (un 404
 * incluido), no era la red.
 */
import type { TripStore } from '@/lib/store';

const RETRY_MS = 5000;

export interface ConnectionEnv {
  /** Donde se oyen `online`, `offline` y los errores de carga. */
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  isOnline: () => boolean;
  /** Falso solo si la petición no llega a tener respuesta. */
  reaches: (url: string) => Promise<boolean>;
}

const browserEnv = (): ConnectionEnv => ({
  target: window,
  isOnline: () => navigator.onLine,
  // `no-cors`: un servidor ajeno sin CORS también es una respuesta.
  reaches: (url) =>
    fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' }).then(
      () => true,
      () => false,
    ),
});

/** Mantiene `isOffline` en el store. Devuelve cómo dejar de hacerlo. */
export function watchConnection(store: TripStore, env: ConnectionEnv = browserEnv()): () => void {
  /** Lo que no ha llegado a su servidor; mientras, se vuelve a probar. */
  let lost: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const checking = new Set<string>();

  const publish = () => store.getState().setOffline(!env.isOnline() || lost !== null);

  const check = async (url: string): Promise<void> => {
    if (checking.has(url) || !env.isOnline()) return;
    checking.add(url);
    const reached = await env.reaches(url);
    checking.delete(url);
    if (stopped) return;
    if (!reached) lost = url;
    else if (lost === url) lost = null;
    publish();
    clearTimeout(timer);
    const pending = lost;
    if (pending !== null) timer = setTimeout(() => void check(pending), RETRY_MS);
  };

  const onOnline = () => {
    lost = null;
    clearTimeout(timer);
    publish();
  };

  // Los errores de carga no burbujean: se oyen en la captura, y así valen todas las fotos.
  const onError = (event: Event) => {
    const image = event.target as Partial<HTMLImageElement> | null;
    if (image?.tagName !== 'IMG') return;
    const url = image.currentSrc || image.src;
    if (url) void check(url);
  };

  env.target.addEventListener('online', onOnline);
  env.target.addEventListener('offline', publish);
  env.target.addEventListener('error', onError, true);
  const unsubscribe = store.subscribe(({ failedLoad }, previous) => {
    if (failedLoad !== null && failedLoad !== previous.failedLoad) void check(failedLoad.url);
  });
  publish();

  return () => {
    stopped = true;
    clearTimeout(timer);
    env.target.removeEventListener('online', onOnline);
    env.target.removeEventListener('offline', publish);
    env.target.removeEventListener('error', onError, true);
    unsubscribe();
  };
}
