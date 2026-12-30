import type { EntryCover } from '@/lib/catalog';
import { coverPath } from '@/lib/catalogCover';

const VISIBILITIES = { PRIVATE: 'Privado', LINK: 'Con enlace', PUBLIC: 'Público' } as const;

export type TripVisibility = keyof typeof VISIBILITIES;

export const visibilityLabel = (visibility: TripVisibility): string => VISIBILITIES[visibility];

/** El visor solo sirve viajes públicos. */
export const viewerPath = (trip: { slug: string; visibility: TripVisibility }): string | null =>
  trip.visibility === 'PUBLIC' ? `/t/${trip.slug}` : null;

const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** `2026-04-12` o un instante ISO, como «12 abr 2026». */
export function formatDate(iso: string): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

export const stopCountLabel = (count: number): string => `${count} ${count === 1 ? 'parada' : 'paradas'}`;

export type ChipTone = 'neutral' | 'accent' | 'ok';

/** Color del chip de visibilidad: lo compartido destaca, lo privado no. */
export const visibilityTone = (visibility: TripVisibility): ChipTone =>
  visibility === 'PUBLIC' ? 'ok' : visibility === 'LINK' ? 'accent' : 'neutral';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Línea de datos de una fila: fecha de inicio (si hay), días, paradas, capítulos (si hay más de uno) y última edición. Sin
 * paradas no hay días ni capítulos que contar: «Todavía sin paradas». Los campos que la API no mande se omiten.
 */
export function tripMeta(trip: { startDate: string | null; stopCount: number; updatedAt: string; days?: number; chapters?: number }): string {
  const parts: string[] = [];
  if (trip.startDate !== null) parts.push(formatDate(trip.startDate));
  if (trip.stopCount === 0) {
    parts.push('Todavía sin paradas');
  } else {
    if (trip.days !== undefined && trip.days > 0) parts.push(plural(trip.days, 'día', 'días'));
    parts.push(stopCountLabel(trip.stopCount));
    if (trip.chapters !== undefined && trip.chapters > 1) parts.push(`${trip.chapters} capítulos`);
  }
  parts.push(`actualizado ${formatDate(trip.updatedAt)}`);
  return parts.join(' · ');
}

/** «2 viajes»; sin viajes queda vacío. */
export const countLabel = (count: number): string => (count === 0 ? '' : plural(count, 'viaje', 'viajes'));

/** Con menos viajes que esto se ofrecen las ideas de viaje del catálogo para empezar. */
export const STARTERS_BELOW = 3;
const STARTERS_MAX = 3;

/** Las ideas de viaje que se ofrecen para empezar, o ninguno si ya tienes viajes de sobra. */
export function starterEntries<T>(templates: readonly T[], tripCount: number): T[] {
  return tripCount < STARTERS_BELOW ? templates.slice(0, STARTERS_MAX) : [];
}

export type Thumb = { kind: 'cover'; cover: EntryCover } | { kind: 'trace'; d: string; start: readonly [number, number] } | { kind: 'marker' };

export const THUMB_BOX = { width: 132, height: 88 } as const;

/** Qué miniatura lleva una fila: la portada, el trazo en un mini mapa o, sin nada, el marcador. */
export function thumbOf(trip: { coverSrc?: string | null; coverWidth?: number | null; coverHeight?: number | null; coverFocus?: string | null; trace?: number[][] }): Thumb {
  const { coverSrc, coverWidth, coverHeight } = trip;
  if (typeof coverSrc === 'string' && typeof coverWidth === 'number' && typeof coverHeight === 'number') {
    return { kind: 'cover', cover: { src: coverSrc, width: coverWidth, height: coverHeight, focus: trip.coverFocus ?? null } };
  }
  const path = coverPath(trip.trace ?? [], THUMB_BOX.width, THUMB_BOX.height, 14);
  // Un solo punto no dibuja línea: ahí vale más el marcador de siempre.
  return path === null || path.d === '' ? { kind: 'marker' } : { kind: 'trace', d: path.d, start: path.start };
}

export type RowActionKey = 'edit' | 'view' | 'public' | 'delete';
export interface RowAction {
  key: RowActionKey;
  /** Destino del enlace; `delete` es una acción, sin destino. */
  to?: string;
}

/** Las acciones del menú de una fila, en orden. «Ver público» solo existe con el viaje publicado. */
export function rowActions(trip: { id: string; slug: string; visibility: TripVisibility }): RowAction[] {
  const publicPath = viewerPath(trip);
  return [
    { key: 'edit', to: `/mis-viajes/${trip.id}/editar` },
    { key: 'view', to: `/mis-viajes/${trip.id}/ver` },
    ...(publicPath === null ? [] : [{ key: 'public' as const, to: publicPath }]),
    { key: 'delete' },
  ];
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description: string;
}

export const VISIBILITY_OPTIONS: ChoiceOption<TripVisibility>[] = [
  { value: 'PRIVATE', label: VISIBILITIES.PRIVATE, description: 'Solo tú lo ves. Puedes cambiarlo cuando quieras.' },
  { value: 'LINK', label: VISIBILITIES.LINK, description: 'Lo ve quien tenga el enlace que crees.' },
  { value: 'PUBLIC', label: VISIBILITIES.PUBLIC, description: 'Aparece en el catálogo de la portada.' },
];
