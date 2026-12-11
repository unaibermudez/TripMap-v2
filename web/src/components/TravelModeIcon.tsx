import type { ReactNode } from 'react';
import type { TravelMode } from '@/lib/schema';

/** Iconos de trazo fino, en la rejilla de 16 px del coche del diseño. */
const SHAPES: Record<TravelMode, ReactNode> = {
  car: (
    <>
      <path d="M2.5 10.5V8l1.6-3.6c.2-.5.6-.8 1.1-.8h5.6c.5 0 .9.3 1.1.8L13.5 8v2.5h-11Z" />
      <circle cx="5" cy="11" r="1.4" />
      <circle cx="11" cy="11" r="1.4" />
    </>
  ),
  bus: (
    <>
      <path d="M3.5 2h9a1 1 0 0 1 1 1v8.5h-11V3a1 1 0 0 1 1-1Z" />
      <path d="M2.5 7h11" />
      <circle cx="5" cy="12" r="1.3" />
      <circle cx="11" cy="12" r="1.3" />
    </>
  ),
  train: (
    <>
      <path d="M4.5 1.5h7A1.5 1.5 0 0 1 13 3v6.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 9.5V3a1.5 1.5 0 0 1 1.5-1.5Z" />
      <path d="M3 6.5h10M5.5 11 3.5 14.5M10.5 11l2 3.5" />
    </>
  ),
  boat: (
    <>
      <path d="M1.5 10.5h13l-2.2 3H3.7Z" />
      <path d="M8 2v8.5M8 2.5l4.5 6H8" />
    </>
  ),
  plane: (
    <path d="M13.5 6.5c.8 0 1.5.7 1.5 1.5s-.7 1.5-1.5 1.5H10l-3 4.5H5.5L7 9.5H4L2.5 11h-1l1-3-1-3h1L4 6.5h3L5.5 2H7l3 4.5h3.5Z" />
  ),
  foot: (
    <>
      <circle cx="8.5" cy="2.5" r="1.3" />
      <path d="M8 5.5 6.5 10l2 2 .5 2.5M6.5 10 5 14.5M8 5.5l2.5 2.5 2 .5M8 5.5 5.5 7l-1 2.5" />
    </>
  ),
};

/** Cómo se llegó a la parada. Es decorado: el texto de al lado ya lo dice. */
export function TravelModeIcon({ mode }: { mode: TravelMode }) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.3}
      className="shrink-0"
    >
      {SHAPES[mode]}
    </svg>
  );
}
