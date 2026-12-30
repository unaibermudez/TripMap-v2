/** Un fallo pasajero: se puede repetir la misma petición. `afterMs`, lo que pide esperar el servidor. */
export interface RetryHint {
  afterMs: number | null;
}

/** `Retry-After` en segundos o como fecha. */
function retryAfterMs(header: string | null, now: number): number | null {
  if (header === null) return null;
  const seconds = Number(header);
  const ms = Number.isNaN(seconds) ? Date.parse(header) - now : seconds * 1000;
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}

/** Si repetir una petición que ha fallado puede servir: con 5xx y 429, y con el 409 de dos escrituras a la vez. */
export function retryHint(status: number, retryAfter: string | null, now = Date.now()): RetryHint | undefined {
  return status >= 500 || status === 429 || status === 409 ? { afterMs: retryAfterMs(retryAfter, now) } : undefined;
}
