const KINDS = { JOURNEY: 'Viaje', TEMPLATE: 'Plantilla' } as const;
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
