import { withBase } from '@/lib/assets';
import { formatPhotoCounter } from '@/lib/format';
import { photoAlt } from '@/lib/panelText';
import { selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const OVERLAY = 'rounded-sm bg-basalt/80';

/**
 * La foto visible de la parada, con su contador, el botón de pantalla completa
 * y el pie. Una parada sin fotos no lleva nada de esto.
 */
export function StopHero({ heightClass = 'h-[176px] md:h-[264px]' }: { heightClass?: string | undefined }) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photo = useTripStore(selectCurrentPhoto);
  const photoIndex = useTripStore((state) => state.photoIndex);
  if (photo === null) return null;

  const total = stop.photos.length;

  return (
    <figure className="shrink-0">
      <div className={`relative mx-4 overflow-hidden rounded-[14px] bg-basalt md:mx-0 md:rounded-none md:bg-raised-2 ${heightClass}`}>
        {/* Con la foto como `key`, al cambiar de parada se monta otra imagen y
            no se queda la anterior a la vista con el pie de la nueva. */}
        <img
          key={photo.src}
          src={withBase(photo.src)}
          alt={photoAlt(photo, stop.name)}
          decoding="async"
          className="block size-full object-cover"
          style={{ objectPosition: photo.focus }}
        />
        {total > 1 && (
          <span
            className={`${OVERLAY} absolute bottom-3 left-3 px-[7px] py-1 font-mono text-[11px] leading-[1.3] text-ui md:py-[3px] md:text-title`}
          >
            {formatPhotoCounter(photoIndex, total)}
          </span>
        )}
        {/* En móvil se toca en 44 px; el recuadro visible es de 32 en los dos. */}
        <button
          type="button"
          aria-label="Ver las fotos a pantalla completa"
          onClick={() => tripStore.getState().openGallery(photoIndex)}
          className="absolute right-1 bottom-1 flex size-11 cursor-pointer items-center justify-center text-ui md:right-3 md:bottom-3 md:size-8 md:text-title"
        >
          <span className={`${OVERLAY} flex size-8 items-center justify-center`}>
            <svg
              width={14}
              height={14}
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path d="M9.5 1.5h5v5M14.5 1.5 9 7M6.5 14.5h-5v-5M1.5 14.5 7 9" />
            </svg>
          </span>
        </button>
      </div>
      {photo.caption !== undefined && (
        <figcaption className="px-4 pt-2 text-xs leading-[1.4] text-secondary md:px-5 md:pt-2.5 md:text-muted">
          {photo.caption}
        </figcaption>
      )}
    </figure>
  );
}
