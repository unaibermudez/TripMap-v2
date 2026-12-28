import { revealThumb } from '@/components/revealThumb';
import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import { photoLabel } from '@/lib/panelText';
import { selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * Las miniaturas de la galería, bajo el pie. Elegir una es `setPhoto`, igual
 * que en la tarjeta: no toca la URL. Con una sola foto no hay tira.
 */
export function GalleryThumbs() {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photoIndex = useTripStore((state) => state.photoIndex);
  if (stop.photos.length < 2) return null;

  return (
    // El relleno de 4 px deja sitio al anillo de la activa, que el desplazamiento
    // recortaría; el margen negativo lo descuenta. En escritorio se para antes
    // del minimapa, como el pie (Gallery.tsx), descontando ese relleno.
    <div className="thin-scroll mx-[-4px] mt-2 mb-[-4px] flex shrink-0 gap-2 overflow-x-auto p-1 gallery-wide:mt-[-4px] gallery-wide:mr-[calc(var(--minimap-w)+44px)] gallery-wide:ml-[92px]">
      {stop.photos.map((photo, index) => {
        const isActive = index === photoIndex;
        return (
          <button
            key={index}
            type="button"
            aria-label={photoLabel('Foto', index, photo)}
            aria-current={isActive ? 'true' : undefined}
            ref={isActive ? revealThumb : undefined}
            onClick={() => tripStore.getState().setPhoto(index)}
            // Como en la tarjeta: la activa lleva el anillo del diseño y el foco,
            // además, otro por dentro. El filo de las demás va pegado y tan
            // apagado como su foto (en el diseño la opacidad es del botón entero).
            className={`relative h-12 w-[72px] shrink-0 cursor-pointer overflow-hidden rounded-[2px] md:rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-title focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:rounded-[2px] md:focus-visible:after:rounded-[10px] focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-title)] gallery-wide:h-16 gallery-wide:w-24 ${
              isActive
                ? 'outline-2 outline-offset-2 outline-title'
                : 'outline-1 outline-white/[0.066]'
            }`}
          >
            {/* La opacidad, en la foto: en el botón apagaría también el foco. */}
            <img
              src={withBase(thumbSrc(photo.src))}
              alt=""
              decoding="async"
              className={`block size-full object-cover ${isActive ? '' : 'opacity-55'}`}
              style={{ objectPosition: photo.focus }}
            />
          </button>
        );
      })}
    </div>
  );
}
