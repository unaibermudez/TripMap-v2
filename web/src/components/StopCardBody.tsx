import { PhotoImage } from '@/components/PhotoImage';
import { useTripStore } from '@/components/TripStoreProvider';
import { withBase } from '@/lib/assets';
import { arrivalSummary, cardEyebrow, photoAlt } from '@/lib/panelText';
import { thumbSrc } from '@/lib/photos';
import { savesData, type Connection } from '@/lib/preload';
import type { Stop } from '@/lib/schema';

const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

interface StopCardBodyProps {
  stop: Stop;
  index: number;
  total: number;
  distance: number | undefined;
  /** En el carrusel, solo las tarjetas cercanas cargan su foto. */
  showPhoto?: boolean;
  /** Ya en la parada, el alto de la foto de la tarjeta crecida; 0 es la tarjeta de siempre. */
  grown?: number;
}

/**
 * Lo de dentro de la tarjeta de una parada, la del carrusel de móvil y la del
 * panel plegado. El texto lleva el id `card-<parada>`, que describe el botón.
 *
 * `max-[20em]` es la letra del navegador agrandada (las media queries en `em` la siguen): el nombre
 * pasa a dos líneas y el título a una, dentro del alto fijo de la tarjeta.
 */
export function StopCardBody({ stop, index, total, distance, showPhoto = true, grown = 0 }: StopCardBodyProps) {
  const photo = stop.photos[0];
  const startDate = useTripStore((state) => state.trip.startDate);
  if (grown > 0 && photo !== undefined) {
    const summary = arrivalSummary(index, stop.arrivalMode, distance);
    const eyebrow = cardEyebrow(startDate, stop, index, total);
    return (
      <>
        <span className="relative block w-full shrink-0 overflow-hidden bg-raised-2" style={{ height: grown }}>
          {savesData(connection()) ? (
            <img
              src={withBase(thumbSrc(photo.src))}
              alt={photoAlt(photo, stop.name)}
              decoding="async"
              draggable={false}
              className="block size-full object-cover"
              style={{ objectPosition: photo.focus }}
            />
          ) : (
            <PhotoImage key={photo.src} photo={photo} alt={photoAlt(photo, stop.name)} fit="object-cover" canRetry={false} />
          )}
        </span>
        <span id={`card-${stop.id}`} className="flex min-h-0 w-full flex-1 flex-col px-[14px] pt-3">
          <span className="flex text-[13px] leading-[18px] text-secondary">
            <span className="shrink-0 whitespace-nowrap">{eyebrow}</span>
            {summary !== '' && <span className="truncate whitespace-pre"> · {summary}</span>}
          </span>
          <span className="mt-[3px] shrink-0 truncate font-serif text-[24px] leading-[25px] font-medium text-title">{stop.name}</span>
          <span className="mt-1 truncate text-[14px] leading-[20px] text-ui">{stop.title}</span>
          {photo.caption !== undefined && <span className="mt-2 truncate text-[13px] leading-[18px] text-secondary">{photo.caption}</span>}
        </span>
      </>
    );
  }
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
