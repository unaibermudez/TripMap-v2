import type { components } from '@/api/schema';
import { formatDate, type TripVisibility } from '@/lib/tripList';

export type ShareLink = components['schemas']['ShareLink'];
export type CreatedShareLink = components['schemas']['CreatedShareLink'];
export type ShareExpiry = components['schemas']['CreateShareLinkRequest']['expiry'];

export const EXPIRY_OPTIONS: readonly { value: ShareExpiry; label: string }[] = [
  { value: 'DAYS_7', label: 'en 7 días' },
  { value: 'DAYS_30', label: 'en 30 días' },
  { value: 'NEVER', label: 'Nunca' },
];

export const VISIBILITY_OPTIONS: readonly { value: TripVisibility; label: string; hint: string }[] = [
  { value: 'PRIVATE', label: 'Privado', hint: 'Solo tú. Cualquier otra persona ve que no existe.' },
  { value: 'LINK', label: 'Por enlace', hint: 'Quien tenga un enlace lo ve, sin cuenta. No sale en el catálogo.' },
  { value: 'PUBLIC', label: 'Público', hint: 'Cualquiera lo ve en su dirección y puede salir en el catálogo.' },
];

const DAY_MS = 86_400_000;

/** La dirección que se comparte: el origen de la app y la ruta del visor por enlace. */
export const shareUrl = (origin: string, token: string): string => `${origin}/s/${token}`;

export const linkTitle = (link: ShareLink): string => `Enlace del ${formatDate(link.createdAt)}`;

/** Cuándo caduca, o por qué ya no abre. `now` se recibe para poder probarlo. */
export function linkDetail(link: ShareLink, now: Date): string {
  if (link.status === 'REVOKED') return 'Revocado: ya no abre';
  if (link.expiresAt === null) return 'No caduca';
  if (link.status === 'EXPIRED') return `Caducó el ${formatDate(link.expiresAt)}`;
  const days = Math.floor((new Date(link.expiresAt).getTime() - now.getTime()) / DAY_MS);
  if (days < 1) return 'Caduca hoy';
  return days === 1 ? 'Caduca en 1 día' : `Caduca en ${days} días`;
}

export const statusLabel = (status: ShareLink['status']): string =>
  ({ ACTIVE: 'Activo', EXPIRED: 'Caducado', REVOKED: 'Revocado' })[status];

/** Un aviso sobre los enlaces según la visibilidad, o `null` si no hace falta. */
export function linksNotice(visibility: TripVisibility, withdrawn: boolean): string | null {
  if (withdrawn) return 'Mientras el viaje sea privado, ningún enlace abre.';
  if (visibility === 'PRIVATE') return 'Mientras el viaje sea privado, ningún enlace abre. Al crear uno, pasa a «Por enlace».';
  if (visibility === 'PUBLIC') return 'Con un viaje público no hace falta enlace; puedes crearlos para mandar uno con caducidad.';
  return null;
}

export const UNKNOWN_AUDIENCE = 'No se sabe quién puede ver el viaje ahora.';

/** Quién podrá ver el viaje con lo que copia «Copiar enlace». */
export const audienceSentence = (visibility: TripVisibility): string =>
  visibility === 'PUBLIC' ? 'Cualquiera puede verlo.' : 'Quien tenga el enlace podrá ver el viaje. No saldrá en el catálogo.';

/**
 * Aviso si al pasar un viaje privado a «Por enlace» van a volver a abrir enlaces de antes, o `null`.
 * `links` es `null` cuando no se han podido leer.
 */
export function reopeningNotice(visibility: TripVisibility, links: readonly Pick<ShareLink, 'status'>[] | null): string | null {
  if (visibility !== 'PRIVATE') return null;
  if (links === null) return 'Si ya habías creado enlaces, también volverán a funcionar.';
  return links.some((link) => link.status === 'ACTIVE') ? 'También volverán a funcionar los enlaces que ya creaste.' : null;
}

export interface KeptLink {
  id: string;
  token: string;
}

/**
 * El enlace que ha creado «Copiar enlace» mientras el editor sigue abierto. El token
 * solo llega al crearlo: se guarda para copiar el mismo en vez de crear otro cada vez.
 */
export function createLinkKeeper() {
  let kept: KeptLink | null = null;
  let creating: Promise<KeptLink | null> | null = null;
  return {
    /** El guardado o, si no hay, el que devuelva `create`; dos peticiones a la vez comparten la creación. */
    get(create: () => Promise<KeptLink | null>): Promise<KeptLink | null> {
      if (kept !== null) return Promise.resolve(kept);
      creating ??= create()
        .then((link) => (kept = link))
        .finally(() => (creating = null));
      return creating;
    },
    /** Los que ya no abren se olvidan: el siguiente será nuevo. Uno que no esté en la lista no dice nada. */
    reconcile(links: readonly Pick<ShareLink, 'id' | 'status'>[]): void {
      if (links.some((link) => link.id === kept?.id && link.status !== 'ACTIVE')) kept = null;
    },
    forget(id: string): void {
      if (kept?.id === id) kept = null;
    },
  };
}

export type LinkKeeper = ReturnType<typeof createLinkKeeper>;
