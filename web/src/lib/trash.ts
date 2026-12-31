import { formatDate, stopCountLabel } from '@/lib/tripList';

/** Lo que dura la papelera mientras la API no lo diga. */
export const DEFAULT_RETENTION_DAYS = 30;

const daysLabel = (days: number): string => `${days} ${days === 1 ? 'día' : 'días'}`;

const startOfDay = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * Cuánto le queda a un viaje, en días de calendario de quien mira: «mañana» es el día siguiente aunque falten
 * más o menos de 24 horas. Lo que ya ha vencido y sigue ahí, «hoy». `urgent` es el último aviso.
 */
export function purgeLabel(purgeAt: string, now: Date): { text: string; urgent: boolean } {
  const days = Math.round((startOfDay(new Date(purgeAt)) - startOfDay(now)) / 86_400_000);
  if (days <= 0) return { text: 'Se borra hoy', urgent: true };
  if (days === 1) return { text: 'Se borra mañana', urgent: true };
  return { text: `Se borra en ${daysLabel(days)}`, urgent: false };
}

/** La fecha de inicio (si hay), los días y las paradas de un viaje borrado. */
export function trashedMeta(trip: { startDate: string | null; days: number; stopCount: number }): string {
  const parts: string[] = [];
  if (trip.startDate !== null) parts.push(formatDate(trip.startDate));
  if (trip.stopCount === 0) parts.push('Todavía sin paradas');
  else {
    if (trip.days > 0) parts.push(daysLabel(trip.days));
    parts.push(stopCountLabel(trip.stopCount));
  }
  return parts.join(' · ');
}

export const trashLinkLabel = (count: number): string => `Papelera · ${count} ${count === 1 ? 'viaje' : 'viajes'}`;

export const retentionSummary = (days: number): string => `Los viajes borrados se guardan ${daysLabel(days)}. Después se borran del todo.`;

export const emptyTrashText = (days: number): string => `Si borras un viaje, lo tendrás aquí ${daysLabel(days)} por si quieres recuperarlo.`;

export const deleteTripText = (title: string, days: number): string =>
  `«${title}» irá a la papelera y podrás recuperarlo durante ${daysLabel(days)}. Si lo compartiste, sus enlaces dejan de funcionar.`;

/** Al que ocupar el foco cuando la fila `id` desaparece: la siguiente, o la anterior si era la última. */
export function neighborId(items: readonly { id: string }[], id: string): string | null {
  const index = items.findIndex((item) => item.id === id);
  return index === -1 ? null : ((items[index + 1] ?? items[index - 1])?.id ?? null);
}
