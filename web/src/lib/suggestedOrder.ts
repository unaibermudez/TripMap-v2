import type { components } from '@/api/schema';
import { formatDistance } from '@/lib/distances';

export type SuggestedOrder = components['schemas']['SuggestedOrder'];

/** Por debajo de esta mejora el orden actual ya se da por bueno. */
const MIN_IMPROVEMENT = 0.05;

/** Los metros que ahorra el orden sugerido, o `null` si no mejora al menos un 5 %. */
export function savedMeters(order: Pick<SuggestedOrder, 'currentDistanceM' | 'suggestedDistanceM'>): number | null {
  const saved = order.currentDistanceM - order.suggestedDistanceM;
  return saved > 0 && saved >= order.currentDistanceM * MIN_IMPROVEMENT ? saved : null;
}

export function suggestionMessage(order: Pick<SuggestedOrder, 'currentDistanceM' | 'suggestedDistanceM'>): string {
  const saved = savedMeters(order);
  return saved === null ? 'El orden actual ya es bueno' : `Ahorras ${formatDistance(saved)} en línea recta`;
}
