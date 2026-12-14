import { useMemo } from 'react';
import { useTripStore } from '@/components/TripStoreProvider';
import type { Stop } from '@/lib/schema';
import { dayMarks, labelAlign, labelRoom, stopCenterRatio } from '@/lib/timeline';

/**
 * Franjas que tiene que haber entre dos etiquetas de día. Con el mínimo de
 * 28 px por franja son 56 px, lo que ocupa "30 ABR" con su raya y su aire.
 */
const DAY_MARK_GAP_SLOTS = 2;

const LABEL_SHIFT = {
  start: 'translateX(-8px)',
  center: 'translateX(-50%)',
  end: 'translateX(calc(-100% + 8px))',
} as const;

/**
 * Centro vertical de línea y marcas. En escritorio el diseño pone la línea de
 * 2px a 41px del interior de 82px, un píxel por debajo de la mitad.
 */
const MIDLINE = 'top-1/2 -translate-y-1/2 md:top-[calc(50%+1px)]';

interface StopTicksProps {
  /** Solo las paradas del capítulo abierto, en orden. */
  stops: readonly Stop[];
  /** Posición de la parada actual dentro de `stops`. */
  localIndex: number;
  currentName: string;
  /** Parada bajo el ratón, dentro de `stops`, o null. */
  hoverLocalIndex?: number | null;
  color: string;
}

/**
 * Lo que se dibuja dentro de la pista: días, línea, tramo recorrido, una marca
 * por parada y el nombre de la actual. Todo es decorado (`aria-hidden`): el
 * control es el `slider` que lo contiene, y por eso las marcas no son botones;
 * con 100 paradas serían 100 paradas de tabulador (§3.5).
 */
export function StopTicks({
  stops,
  localIndex,
  currentName,
  hoverLocalIndex = null,
  color,
}: StopTicksProps) {
  const count = stops.length;
  const startDate = useTripStore((state) => state.trip.startDate);
  const days = useMemo(() => dayMarks(startDate, stops, DAY_MARK_GAP_SLOTS), [startDate, stops]);
  const currentCenter = `${stopCenterRatio(localIndex, count) * 100}%`;
  // Bajo la pista va el nombre de la actual o, mientras el ratón está sobre
  // otra marca, el de esa, más apagado.
  const hovered =
    hoverLocalIndex !== null && hoverLocalIndex !== localIndex ? stops[hoverLocalIndex] : undefined;
  const labelIndex = hovered === undefined ? localIndex : (hoverLocalIndex ?? localIndex);
  const labelCenter = `${stopCenterRatio(labelIndex, count) * 100}%`;
  const align = labelAlign(labelIndex, count);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {days.map((day) => (
        <span
          key={day.localIndex}
          className={`absolute top-[14px] ${
            day.localIndex === 0 ? '' : '-translate-x-[3px]'
          } border-l border-white/[0.22] pl-[7px] font-mono text-[10px] leading-none tracking-[0.1em] whitespace-nowrap text-muted uppercase max-md:hidden`}
          // La primera va pegada al borde: desplazada, el scroller recortaría su raya.
          style={{ left: `${(day.localIndex / count) * 100}%` }}
        >
          {day.label}
        </span>
      ))}

      <span className={`absolute inset-x-0 h-0.5 ${MIDLINE} bg-white/16`} />
      {/* Sin transición, como todo salvo el vuelo del mapa (§8). */}
      <span
        className={`absolute left-0 h-0.5 ${MIDLINE}`}
        style={{ width: currentCenter, backgroundColor: color }}
      />

      {stops.map((stop, index) => (
        <Tick
          key={stop.id}
          left={`${stopCenterRatio(index, count) * 100}%`}
          state={index < localIndex ? 'visited' : index === localIndex ? 'current' : 'pending'}
          color={color}
        />
      ))}

      <span
        className={`absolute top-[58px] truncate text-xs leading-none font-semibold whitespace-nowrap max-md:hidden ${
          hovered === undefined ? 'text-title' : 'text-secondary-strong'
        }`}
        style={{
          left: labelCenter,
          transform: LABEL_SHIFT[align],
          maxWidth: `max(11rem, calc(${labelRoom(labelIndex, count) * 100}% + ${align === 'center' ? 0 : 8}px))`,
        }}
      >
        {hovered?.name ?? currentName}
      </span>
    </div>
  );
}

interface TickProps {
  left: string;
  state: 'visited' | 'current' | 'pending';
  color: string;
}

function Tick({ left, state, color }: TickProps) {
  const base = `absolute -translate-x-1/2 rounded-full ${MIDLINE}`;

  if (state === 'current') {
    return (
      <span
        className={`${base} size-3.5 border-2 border-basalt md:size-4`}
        style={{ left, backgroundColor: color, boxShadow: `0 0 0 1.5px ${color}` }}
      />
    );
  }

  if (state === 'visited') {
    return (
      <span
        className={`${base} size-2 md:size-2.5`}
        style={{ left, backgroundColor: color }}
      />
    );
  }

  return (
    <span
      className={`${base} size-2 border-[1.5px] border-[rgba(244,247,248,0.7)] bg-basalt md:size-2.5 md:border-2`}
      style={{ left }}
    />
  );
}
