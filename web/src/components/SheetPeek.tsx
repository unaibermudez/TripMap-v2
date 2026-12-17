import { StopMeta } from '@/components/StopMeta';
import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import { selectCurrentStop } from '@/lib/store';
import { useTripStore } from '@/components/TripStoreProvider';

/**
 * La cabecera de la hoja de móvil recogida: la línea de arriba, el título y una
 * miniatura de la parada, que avisa de que hay fotos y relato debajo y, al
 * pulsarla, despliega la hoja.
 */
export function SheetPeek() {
  const stop = useTripStore(selectCurrentStop);
  const openStory = useTripStore((state) => state.openStory);
  const photo = stop.photos[0];

  return (
    <div className="flex items-start gap-3 pr-4">
      <div className="min-w-0 flex-1">
        <StopMeta compact />
      </div>
      {photo !== undefined && (
        <button
          type="button"
          onClick={openStory}
          aria-label="Abrir el relato de la parada"
          className="mt-3.5 shrink-0 cursor-pointer rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <img
            key={photo.src}
            src={withBase(thumbSrc(photo.src))}
            alt=""
            width={photo.width}
            height={photo.height}
            className="size-14 rounded-[3px] object-cover"
          />
        </button>
      )}
    </div>
  );
}
