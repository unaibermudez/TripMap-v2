import { revealThumb } from '@/components/revealThumb';
import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import { photoLabel } from '@/lib/panelText';
import { selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * Una miniatura por foto, bajo la foto del panel de escritorio. Elegir una
 * es `setPhoto`: no toca la URL. Con una sola foto no hay tira.
 */
export function PhotoStrip() {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photoIndex = useTripStore((state) => state.photoIndex);
  const arrival = useTripStore((state) => state.arrival);
  if (stop.photos.length < 2) return null;
  // De camino guardan su sitio, para que al llegar no se mueva nada.
  const shown = arrival === 'travelling' ? 'pointer-events-none opacity-0 not-focus-within:invisible' : arrival === 'arriving' ? 'arrival-in' : '';

  return (
    <div className={`thin-scroll flex shrink-0 gap-2 overflow-x-auto px-4 pt-2.5 pb-1 keyboard:gap-1.5 ${shown}`}>
      {stop.photos.map((photo, index) => {
        const isActive = index === photoIndex;
        return (
          <button
            // Por posición y no por foto: al cambiar de parada los botones se
            // reutilizan y el que tenía el foco lo conserva.
            key={index}
            type="button"
            aria-label={photoLabel('Ver foto', index, photo)}
            aria-current={isActive ? 'true' : undefined}
            ref={isActive ? revealThumb : undefined}
            onClick={() => tripStore.getState().setPhoto(index)}
            // La activa lleva el anillo del diseño; el foco, además, otro por
            // dentro, para que no se confundan. Sin hueco para un anillo más
            // ancho: la tira no tiene más que 4 px de aire debajo. En el diseño
            // la opacidad de las inactivas es del botón entero, así que su filo
            // va tan apagado como la foto (0,12 × 0,6).
            className={`relative h-11 w-[52px] shrink-0 cursor-pointer overflow-hidden rounded-sm outline-offset-2 keyboard:h-[30px] keyboard:w-11 keyboard:rounded-[3px] focus-visible:outline-2 focus-visible:outline-title focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:rounded-[inherit] focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-title)] ${
              isActive ? 'outline-2 outline-accent' : 'outline-1 outline-white/[0.072]'
            }`}
          >
            {/* La opacidad, en la foto: en el botón apagaría también el foco. */}
            <img
              src={withBase(thumbSrc(photo.src))}
              alt=""
              loading="lazy"
              decoding="async"
              className={`block size-full object-cover ${isActive ? '' : 'opacity-60 keyboard:opacity-50'}`}
              style={{ objectPosition: photo.focus }}
            />
          </button>
        );
      })}
    </div>
  );
}
