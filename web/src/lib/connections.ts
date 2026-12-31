/** Textos y datos de las pantallas de asistentes conectados (ADR 0011). */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El `?solicitud=` de `/conectar`, o `null` si no tiene forma de identificador. */
export function connectionRequestId(value: string | null): string | null {
  return value !== null && UUID.test(value) ? value : null;
}

/** La dirección que se pega en el asistente. */
export const assistantAddress = (origin: string): string => `${origin}/mcp`;

/** El dominio del identificador del cliente, que es lo que no puede inventarse (el nombre sí). */
export function clientDomain(clientId: string): string {
  try {
    return new URL(clientId).hostname || clientId;
  } catch {
    return clientId;
  }
}

export function returnText(redirectHost: string, local: boolean): string {
  return local ? `una app de tu ordenador (${redirectHost})` : redirectHost;
}

export function permissionChips({ canPublish, canDelete }: { canPublish: boolean; canDelete: boolean }) {
  const chips: { label: string; tone: 'neutral' | 'accent' | 'warn' }[] = [{ label: 'Leer, crear y editar', tone: 'neutral' }];
  if (canPublish) chips.push({ label: 'Publicar', tone: 'accent' });
  if (canDelete) chips.push({ label: 'Borrar', tone: 'warn' });
  return chips;
}

// Son instantes, no días de calendario: se cuentan en la hora de quien mira.
const DAY = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit' });

export function lastUsedText(lastUsedAt: string | null | undefined, now: Date): string {
  if (!lastUsedAt) return 'Todavía sin usar';
  const used = new Date(lastUsedAt);
  return used.toDateString() === now.toDateString() ? `Usado hoy a las ${TIME.format(used)}` : `Usado el ${DAY.format(used)}`;
}

/** Sin año: una conexión dura 90 días como mucho. */
export function validityText(createdAt: string, expiresAt: string): string {
  return `Conectado el ${DAY.format(new Date(createdAt))} · caduca el ${DAY.format(new Date(expiresAt))}`;
}

/** A dónde se puede mandar el navegador al responder: https, o http a este mismo ordenador. */
export function safeRedirect(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
}
