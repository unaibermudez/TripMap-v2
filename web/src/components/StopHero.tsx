import { PhotoImage } from '@/components/PhotoImage';
import { formatPhotoCounter } from '@/lib/format';
import { photoAlt } from '@/lib/panelText';
import { selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const OVERLAY = 'rounded-sm bg-basalt/80';

export interface StopHeroProps {
  /** En el panel de escritorio, el alto de la foto. */
  height?: number | undefined;
  /** En el panel de escritorio, el icono de ampliar. */
  expandIcon?: boolean;
}

/**
 * La foto visible de la parada, que al tocarla se abre en grande, con su
 * contador y el pie. Una parada sin fotos no lleva nada de esto.
 */
export function StopHero({ height, expandIcon = false }: StopHeroProps) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photo = useTripStore(selectCurrentPhoto);
  const photoIndex = useTripStore((state) => state.photoIndex);
  if (photo === null) return null;

  const total = stop.photos.length;

  return (
    <figure className="shrink-0">
      <div
        data-photo-box
        tabIndex={-1}
        className="relative mx-4 h-[176px] overflow-hidden rounded-[14px] bg-basalt"
        style={{ height }}
      >
        {/* Con la foto como `key`, al cambiar de parada se monta otra imagen y
            no se queda la anterior a la vista con el pie de la nueva. */}
        <PhotoImage key={photo.src} photo={photo} alt={photoAlt(photo, stop.name)} fit="object-cover" />
        {total > 1 && (
          <span
            className={`${OVERLAY} absolute bottom-3 left-3 px-[7px] py-1 font-mono text-[11px] leading-[1.3] text-ui`}
          >
            {formatPhotoCounter(photoIndex, total)}
          </span>
        )}
        {/* La foto entera es el botón. Deslizar sobre ella desplaza la hoja y no la abre. */}
        <button
          type="button"
          data-open-photos
          aria-label="Ver las fotos a pantalla completa"
          onClick={() => tripStore.getState().openGallery(photoIndex)}
          className="absolute inset-0 flex cursor-pointer items-end justify-end rounded-[14px] p-2 text-ui -outline-offset-2"
        >
          {expandIcon && (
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
          )}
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
