import { useTripStore } from '@/components/TripStoreProvider';
import { withBase } from '@/lib/assets';
import { arrivalSummary, cardEyebrow } from '@/lib/panelText';
import { thumbSrc } from '@/lib/photos';
import type { Stop } from '@/lib/schema';

interface StopCardBodyProps {
  stop: Stop;
  index: number;
  total: number;
  distance: number | undefined;
  /** En el carrusel, solo las tarjetas cercanas cargan su foto. */
  showPhoto?: boolean;
}

/**
 * Lo de dentro de la tarjeta de una parada, la del carrusel de móvil y la del
 * panel plegado. El texto lleva el id `card-<parada>`, que describe el botón.
 *
 * `max-[20em]` es la letra del navegador agrandada (las media queries en `em` la siguen): el nombre
 * pasa a dos líneas y el título a una, dentro del alto fijo de la tarjeta.
 */
export function StopCardBody({ stop, index, total, distance, showPhoto = true }: StopCardBodyProps) {
  const photo = stop.photos[0];
  const startDate = useTripStore((state) => state.trip.startDate);
  return (
    <>
      {photo !== undefined && (
        <span className="h-full w-[118px] shrink-0 bg-raised-2 max-[380px]:w-[100px] max-[20em]:w-[100px]">
          {showPhoto && (
            <img
              src={withBase(thumbSrc(photo.src))}
              alt=""
              decoding="async"
              draggable={false}
              className="block size-full object-cover"
              style={{ objectPosition: photo.focus }}
            />
          )}
        </span>
      )}
      <span id={`card-${stop.id}`} className="flex min-w-0 flex-1 flex-col gap-[3px] px-[14px] py-[13px] max-[20em]:py-[6px]">
        <span className="truncate text-[13px] leading-[18px] text-secondary">{cardEyebrow(startDate, stop, index, total)}</span>
        <span className="shrink-0 truncate font-serif text-[21px] leading-[25px] font-medium text-title max-[20em]:line-clamp-2 max-[20em]:whitespace-normal">{stop.name}</span>
        <span className="line-clamp-2 h-[40px] text-[15px] leading-[20px] text-ui max-[20em]:line-clamp-1 max-[20em]:h-[20px]">{stop.title}</span>
        <span className="truncate text-[13px] leading-[18px] text-secondary">{arrivalSummary(index, stop.arrivalMode, distance)}</span>
      </span>
    </>
  );
}
