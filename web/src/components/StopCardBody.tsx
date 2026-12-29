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
 */
export function StopCardBody({ stop, index, total, distance, showPhoto = true }: StopCardBodyProps) {
  const photo = stop.photos[0];
  const startDate = useTripStore((state) => state.trip.startDate);
  return (
    <>
      {photo !== undefined && (
        <span className="h-full w-[118px] shrink-0 bg-raised-2 max-[380px]:w-[100px]">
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
      <span id={`card-${stop.id}`} className="flex min-w-0 flex-1 flex-col gap-[3px] px-3.5 py-[13px]">
        <span className="truncate text-[13px] leading-[18px] text-secondary">{cardEyebrow(startDate, stop, index, total)}</span>
        <span className="truncate font-serif text-[21px] leading-[25px] font-medium text-title">{stop.name}</span>
        <span className="line-clamp-2 h-10 text-[15px] leading-5 text-ui">{stop.title}</span>
        <span className="truncate text-[13px] leading-[18px] text-secondary">{arrivalSummary(index, stop.arrivalMode, distance)}</span>
      </span>
    </>
  );
}
