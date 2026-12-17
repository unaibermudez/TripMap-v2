import { STOP_TITLE_ID } from '@/components/StopMeta';
import { withBase } from '@/lib/assets';
import { thumbSrc } from '@/lib/photos';
import { chipEyebrow } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * La parada activa en la vista general, en pequeño: foto, capítulo, nombre y
 * título. Es un botón que vuelve a ella con el relato a la vista. En escritorio
 * es una placa arriba a la derecha, en el sitio de la tarjeta; en móvil, la
 * cabecera de la hoja recogida.
 */
export function OverviewChip() {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const photo = useTripStore(selectCurrentPhoto);

  const onClick = () => {
    tripStore.getState().openStory();
    // La ficha se va con la vista general y el foco se iría con ella: pasa al
    // título del relato en cuanto se pinta.
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus());
  };

  return (
    <button
      type="button"
      aria-label={`Abrir el relato de ${stop.name}`}
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-3.5 px-4 pt-3.5 pb-3 text-left md:rounded-[4px] md:border md:border-hairline md:bg-[rgba(16,23,27,0.96)] md:py-2.5 md:pr-4 md:pl-2.5 md:hover:border-white/14 md:hover:bg-[#19242A]"
    >
      {photo !== null && (
        <img
          src={withBase(thumbSrc(photo.src))}
          alt=""
          decoding="async"
          className="size-16 shrink-0 rounded-[2px] object-cover"
          style={{ objectPosition: photo.focus }}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span
          className="font-mono text-[10px] leading-[1.3] tracking-[0.12em] uppercase"
          style={{ color: chapter.color }}
        >
          {chipEyebrow(chapter.title, currentStopIndex, trip.stops.length)}
        </span>
        <span className="font-serif text-[21px] leading-[1.1] font-medium text-title">
          {stop.name}
        </span>
        <span className="text-xs leading-[1.3] text-secondary">{stop.title}</span>
      </span>
      <svg
        width={16}
        height={16}
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        className="shrink-0 text-ui"
      >
        <path d="M6 3l5 5-5 5" />
      </svg>
    </button>
  );
}
