import { useEffect, useState } from 'react';
import { api } from '@/api/client';

export interface Providers {
  google: boolean;
  /** Si se pueden crear cuentas nuevas. */
  registration: boolean;
  /** Si se pueden conectar asistentes de IA. */
  mcp: boolean;
  /** No se ha podido preguntar: lo demás es la suposición, no la respuesta del servidor. */
  failed: boolean;
}

/** Lo que se supone si no se puede preguntar: nada que ofrecer que luego falle. */
const CLOSED: Providers = { google: false, registration: false, mcp: false, failed: true };

let request: Promise<Providers> | null = null;

function fetchProviders(): Promise<Providers> {
  request ??= api
    .GET('/api/v1/auth/providers')
    .then(({ data }) => {
      if (data === undefined) throw new Error('Sin respuesta.');
      return { google: data.google === true, registration: data.registration === true, mcp: data.mcp === true, failed: false };
    })
    .catch(() => {
      // No se recuerda el fallo: la siguiente pantalla vuelve a preguntar.
      request = null;
      return CLOSED;
    });
  return request;
}

/** Las formas de entrar del servidor; `null` mientras se preguntan. */
export function useProviders(): Providers | null {
  const [providers, setProviders] = useState<Providers | null>(null);
  useEffect(() => {
    let cancelled = false;
    void fetchProviders().then((found) => {
      if (!cancelled) setProviders(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return providers;
}
