import { useLayoutEffect, useRef, useState } from 'react';
import { PhotoImage } from '@/components/PhotoImage';
import { formatPhotoCounter } from '@/lib/format';
import { photoAlt } from '@/lib/panelText';
import { savesData, type Connection } from '@/lib/preload';
import { nearestSlide } from '@/lib/sheetDrag';
import { selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

const OVERLAY = 'rounded-sm bg-basalt/80';

export interface StopHeroProps {
  /** En el panel de escritorio, el alto de la foto. */
  height?: number | undefined;
  /** En el panel de escritorio, el icono de ampliar. */
  expandIcon?: boolean;
  /** En la hoja del móvil, las fotos se deslizan. */
  swipeable?: boolean;
}

/** Dónde queda el scroll con cada foto de la tira encajada. */
const slideOffsets = (strip: HTMLElement): number[] => {
  const slides = [...strip.children] as HTMLElement[];
  const first = slides[0]?.offsetLeft ?? 0;
  return slides.map((slide) => Math.min(slide.offsetLeft - first, strip.scrollWidth - strip.clientWidth));
};

/**
 * Las fotos de la parada en una tira que se desliza con el scroll nativo; la
 * visible es la del store. Solo se piden la visible y la vecina hacia la que se va.
 */
function HeroSlides() {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photoIndex = useTripStore((state) => state.photoIndex);
  const step = useTripStore((state) => state.photoStep);
  const strip = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const { connection } = navigator as Navigator & { connection?: Connection };
  const current = stop.photos[photoIndex];

  // Si la foto ha cambiado por fuera (la galería), la tira se pone en ella.
  useLayoutEffect(() => {
    const element = strip.current;
    if (element === null) return;
    const offsets = slideOffsets(element);
    if (nearestSlide(element.scrollLeft, offsets) === photoIndex) return;
    element.scrollTo({ left: offsets[photoIndex] ?? 0, behavior: 'instant' });
  }, [photoIndex]);

  return (
    <div
      ref={strip}
      data-hero-strip
      onScroll={(event) => {
        const element = event.currentTarget;
        tripStore.getState().setPhoto(nearestSlide(element.scrollLeft, slideOffsets(element)));
      }}
      className="flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]"
    >
      {stop.photos.map((photo, index) => {
        const isCurrent = index === photoIndex;
        const wanted =
          isCurrent ||
          seen.has(photo.src) ||
          (current !== undefined && seen.has(current.src) && index === photoIndex + step && !savesData(connection));
        return (
          <div
            key={`${index} ${photo.src}`}
            data-photo-box={isCurrent ? '' : undefined}
            tabIndex={-1}
            aria-hidden={isCurrent ? undefined : true}
            className={`relative h-[176px] shrink-0 snap-always overflow-hidden rounded-[14px] bg-basalt ${
              stop.photos.length > 1 ? 'w-[calc(100%-28px)] snap-start last:snap-end' : 'w-full'
            }`}
          >
            {wanted && (
              <PhotoImage
                photo={photo}
                alt={isCurrent ? photoAlt(photo, stop.name) : ''}
                fit="object-cover"
                canRetry={isCurrent}
                onLoad={() => setSeen((previous) => new Set(previous).add(photo.src))}
              />
            )}
            <button
              type="button"
              data-open-photos={isCurrent ? '' : undefined}
              tabIndex={isCurrent ? 0 : -1}
              aria-label="Ver las fotos a pantalla completa"
              onClick={() => tripStore.getState().openGallery(index)}
              className="absolute inset-0 cursor-pointer rounded-[14px] -outline-offset-2"
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * La foto visible de la parada, que al tocarla se abre en grande, con su
 * contador y el pie. Una parada sin fotos no lleva nada de esto.
 */
export function StopHero({ height, expandIcon = false, swipeable = false }: StopHeroProps) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const photo = useTripStore(selectCurrentPhoto);
  const photoIndex = useTripStore((state) => state.photoIndex);
  const arrival = useTripStore((state) => state.arrival);
  if (photo === null) return null;

  const total = stop.photos.length;
  // De camino, en el panel queda el hueco de la foto, atenuado, y nada suyo a la vista.
  const travelling = !swipeable && arrival === 'travelling';
  const caption = photo.caption !== undefined && (
    <figcaption className={`px-4 pt-2 text-xs leading-[1.4] text-secondary ${travelling ? 'opacity-0' : ''}`}>
      {photo.caption}
    </figcaption>
  );
  const counter = total > 1 && (
    <span
      className={`${OVERLAY} pointer-events-none absolute bottom-3 ${swipeable ? 'left-7 z-10' : 'left-3'} px-[7px] py-1 font-mono text-[11px] leading-[1.3] text-ui`}
    >
      {formatPhotoCounter(photoIndex, total)}
    </span>
  );

  if (swipeable) {
    return (
      <figure className="shrink-0">
        <div className="relative">
          <HeroSlides />
          {counter}
        </div>
        {caption}
      </figure>
    );
  }

  return (
    <figure className="shrink-0">
      <div
        data-photo-box
        tabIndex={-1}
        className="relative h-[176px] overflow-hidden bg-basalt"
        style={{ height }}
      >
        {/* Con la foto como `key`, al cambiar de parada se monta otra imagen y
            no se queda la anterior a la vista con el pie de la nueva. */}
        <div
          // Por parada: cada llegada arranca su entrada desde cero.
          key={stop.id}
          className={`absolute inset-0 ${travelling ? 'opacity-0' : arrival === 'arriving' ? 'arrival-in' : ''}`}
        >
          <PhotoImage key={photo.src} photo={photo} alt={photoAlt(photo, stop.name)} fit="object-cover" />
        </div>
        {!travelling && counter}
        {/* La foto entera es el botón. Deslizar sobre ella desplaza la hoja y no la abre. */}
        <button
          type="button"
          data-open-photos
          aria-label="Ver las fotos a pantalla completa"
          // De camino, el toque deja la llegada terminada; ya puesta, abre la foto.
          onClick={() => (travelling ? tripStore.getState().arrive() : tripStore.getState().openGallery(photoIndex))}
          className="absolute inset-0 flex cursor-pointer items-end justify-end p-2 text-ui -outline-offset-2"
        >
          {expandIcon && !travelling && (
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
      {caption}
    </figure>
  );
}
