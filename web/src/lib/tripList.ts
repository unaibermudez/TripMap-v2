const KINDS = { JOURNEY: 'Viaje', TEMPLATE: 'Itinerario' } as const;
const VISIBILITIES = { PRIVATE: 'Privado', LINK: 'Con enlace', PUBLIC: 'Público' } as const;

export type TripKind = keyof typeof KINDS;
export type TripVisibility = keyof typeof VISIBILITIES;

export const kindLabel = (kind: TripKind): string => KINDS[kind];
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

/** Línea de datos de una fila: fecha de inicio (si hay), paradas y última edición. La API no da días ni capítulos. */
export function tripMeta(trip: { startDate: string | null; stopCount: number; updatedAt: string }): string {
  const parts = [stopCountLabel(trip.stopCount), `actualizado ${formatDate(trip.updatedAt)}`];
  if (trip.startDate !== null) parts.unshift(formatDate(trip.startDate));
  return parts.join(' · ');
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

export const KIND_OPTIONS: ChoiceOption<TripKind>[] = [
  { value: 'JOURNEY', label: KINDS.JOURNEY, description: 'Lo cuentas tal como fue o va a ser' },
  { value: 'TEMPLATE', label: KINDS.TEMPLATE, description: 'Otros lo duplican con su fecha' },
];

export const VISIBILITY_OPTIONS: ChoiceOption<TripVisibility>[] = [
  { value: 'PRIVATE', label: VISIBILITIES.PRIVATE, description: 'Solo tú lo ves. Puedes cambiarlo cuando quieras.' },
  { value: 'LINK', label: VISIBILITIES.LINK, description: 'Lo ve quien tenga el enlace que crees.' },
  { value: 'PUBLIC', label: VISIBILITIES.PUBLIC, description: 'Aparece en el catálogo de la portada.' },
];
