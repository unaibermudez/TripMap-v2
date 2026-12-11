import type { TravelMode } from '@/lib/schema';

const MODE_LABELS: Record<TravelMode, string> = {
  bus: 'en autobús',
  train: 'en tren',
  car: 'en coche',
  boat: 'en barco',
  plane: 'en avión',
  foot: 'a pie',
};

/** Cómo se hizo el tramo, para escribirlo detrás de "Llegada". */
export function travelModeLabel(mode: TravelMode): string {
  return MODE_LABELS[mode];
}

/** "Llegada en coche": la línea de la tarjeta de escritorio. */
export function arrivalLabel(mode: TravelMode): string {
  return `Llegada ${travelModeLabel(mode)}`;
}

/** "En coche": la misma idea, más corta, para la hoja de móvil. */
export function travelModeHeading(mode: TravelMode): string {
  const label = travelModeLabel(mode);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

