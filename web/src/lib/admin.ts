import { formatDate, kindLabel, visibilityLabel, type TripKind, type TripVisibility } from '@/lib/tripList';

export interface PublishedTripRow {
  id: string;
  title: string;
  kind: TripKind;
  visibility: TripVisibility;
  featured: boolean;
  updatedAt: string;
}

/** Una línea por viaje: «Viaje · Público · destacado · 12 abr 2026». */
export function publishedTripLine(trip: PublishedTripRow): string {
  return [kindLabel(trip.kind), visibilityLabel(trip.visibility), trip.featured ? 'destacado' : null, formatDate(trip.updatedAt)]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/** Lo que dice el botón de una cuenta y la acción que hará. */
export function userAction(user: { disabled: boolean }): { label: string; action: 'enable' | 'disable' } {
  return user.disabled ? { label: 'Reactivar', action: 'enable' } : { label: 'Desactivar', action: 'disable' };
}
