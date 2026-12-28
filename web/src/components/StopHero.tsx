import { withBase } from '@/lib/assets';
import { formatPhotoCounter } from '@/lib/format';
import { photoAlt } from '@/lib/panelText';
import { selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const OVERLAY = 'rounded-sm bg-basalt/80';

export interface StopHeroProps {
  /** En el panel de escritorio, el alto de la foto. */
  height?: number | undefined;
  /** La foto entera abre la galería, y no solo su botón. */
  wholePhoto?: boolean;
}

/**
 * La foto visible de la parada, con su contador, el botón de pantalla completa
 * y el pie. Una parada sin fotos no lleva nada de esto.
 */
export function StopHero({ height, wholePhoto = false }: StopHeroProps) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photo = useTripStore(selectCurrentPhoto);
  const photoIndex = useTripStore((state) => state.photoIndex);
  if (photo === null) return null;

  const total = stop.photos.length;

  return (
    <figure className="shrink-0">
      <div
        className="relative mx-4 h-[176px] overflow-hidden rounded-[14px] bg-basalt"
        style={{ height }}
      >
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
            className={`${OVERLAY} absolute bottom-3 left-3 px-[7px] py-1 font-mono text-[11px] leading-[1.3] text-ui`}
          >
            {formatPhotoCounter(photoIndex, total)}
          </span>
        )}
        {/* Se toca en 44 px o en toda la foto; el recuadro visible es de 32. */}
        <button
          type="button"
          aria-label="Ver las fotos a pantalla completa"
          onClick={() => tripStore.getState().openGallery(photoIndex)}
          className={`absolute flex cursor-pointer text-ui ${
            wholePhoto
              ? 'inset-0 items-end justify-end rounded-[14px] p-2 -outline-offset-2'
              : 'right-1 bottom-1 size-11 items-center justify-center'
          }`}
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
        <figcaption className="px-4 pt-2 text-xs leading-[1.4] text-secondary">
          {photo.caption}
        </figcaption>
      )}
    </figure>
  );
}
