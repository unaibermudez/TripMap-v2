import { useEffect, useRef, type CSSProperties } from 'react';
import { GalleryMinimap } from '@/components/GalleryMinimap';
import { GalleryThumbs } from '@/components/GalleryThumbs';
import { PhotoImage } from '@/components/PhotoImage';
import { OPEN_PHOTOS, PhotoViewer } from '@/components/PhotoViewer';
import { useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { isUndivided } from '@/lib/defaultChapter';
import { isGalleryWide } from '@/lib/layout';
import { formatDateRange } from '@/lib/dates';
import { galleryCounter, galleryLabel, photoAlt } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentPhoto, selectCurrentStop } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * Las fotos de la parada activa a pantalla completa, sobre el mapa velado. Es un
 * `<dialog>` nativo en modal: el resto de la página queda inerte mientras está
 * abierto y, al cerrarlo, el navegador devuelve el foco a donde estaba (el
 * botón de pantalla completa). El contenido solo existe con la galería abierta.
 */
export function Gallery() {
  const tripStore = useTripStoreApi();
  const isOpen = useTripStore((state) => state.isGalleryOpen);
  const stop = useTripStore(selectCurrentStop);
  const dialogRef = useRef<HTMLDialogElement>(null);
  // El mismo criterio que la variante `gallery-wide`: móvil y móvil apaisado llevan el otro visor.
  const isWide = isGalleryWide(useViewportWidth(), useViewportHeight());

  // El puente con el DOM, como el de MapView: el diálogo se abre y se cierra con
  // métodos, así que sigue a `isGalleryOpen`.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) {
      dialog.close();
      // Si el botón que abrió ya no está (se ha cambiado de parada) o su foto ya no
      // es la visible de la tira, el foco va al de ahora.
      const focused = document.activeElement;
      if (focused === document.body || focused?.closest('[data-hero-strip]')) {
        document.querySelector<HTMLElement>(OPEN_PHOTOS)?.focus({ preventScroll: true });
      }
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={galleryLabel(stop.name)}
      // Esc no llega aquí: lo atiende el listener de teclado de App, que cierra
      // la galería en el store y cancela la tecla, y una tecla cancelada no pide
      // cerrar el diálogo. Lo que sí llega (el gesto de atrás en Android) pasa
      // también por el store: `cancel` se cancela para que el DOM no se cierre
      // por su cuenta y, si el navegador no deja cancelarlo, `close` pone el
      // store al día. `closeGallery` sin cambio no avisa. `close` llega en una
      // tarea aparte: si para entonces se ha vuelto a abrir, no es de este cierre.
      onCancel={(event) => {
        event.preventDefault();
        tripStore.getState().closeGallery();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open) tripStore.getState().closeGallery();
      }}
      // En escritorio el mapa se adivina detrás, como en el diseño; en móvil el
      // fondo lo pone el visor, que lo aclara al arrastrar para cerrar.
      className="m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 text-ui backdrop:bg-transparent gallery-wide:backdrop:bg-[rgba(8,12,14,0.9)]"
    >
      {isOpen && (isWide ? <GalleryContent /> : <PhotoViewer />)}
    </dialog>
  );
}

function CloseIcon() {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      className="shrink-0"
    >
      <path d="M2 2l10 10M12 2 2 12" />
    </svg>
  );
}

interface StepButtonProps {
  direction: 'prev' | 'next';
  enabled: boolean;
}

/**
 * «Foto anterior» o «Foto siguiente», a los lados de la foto. Como la
 * navegación de la tarjeta: en un extremo no da la vuelta, se marca con
 * `aria-disabled` (con `disabled` perdería el foco) y se apaga la flecha, no el
 * botón, para que el anillo de foco se vea entero. Solo en escritorio, a media
 * altura del hueco de la foto: 96 px por arriba y 204 por abajo, así que su
 * centro queda 54 px por encima del de la ventana (a 900 de alto, en 396).
 */
function StepButton({ direction, enabled }: StepButtonProps) {
  const tripStore = useTripStoreApi();
  const isPrev = direction === 'prev';
  return (
    <button
      type="button"
      aria-label={isPrev ? 'Foto anterior' : 'Foto siguiente'}
      aria-disabled={enabled ? undefined : true}
      onClick={() => {
        if (!enabled) return;
        const state = tripStore.getState();
        if (isPrev) state.prevPhoto();
        else state.nextPhoto();
      }}
      className={`absolute top-[calc(50%-78px)] hidden size-12 items-center justify-center rounded-full border border-line bg-plate text-title gallery-wide:flex ${
        isPrev ? 'left-6' : 'right-6'
      } ${enabled ? 'cursor-pointer hover:bg-raised-2' : 'cursor-default'}`}
    >
      <svg
        width={18}
        height={14}
        viewBox="0 0 18 14"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        className={enabled ? '' : 'opacity-35'}
      >
        <path d={isPrev ? 'M17 7H2M7 1 1 7l6 6' : 'M1 7h15M11 1l6 6-6 6'} />
      </svg>
    </button>
  );
}

/**
 * Lo que se ve con la galería abierta. En escritorio, como en el diseño:
 * cabecera, foto entera de margen a margen con las flechas a los lados, pie con
 * la fecha y miniaturas; abajo a la derecha, el minimapa. En móvil (y en un
 * móvil apaisado, que no tiene alto para lo anterior), sin diseño: cabecera,
 * foto con el pie justo debajo, centradas en el hueco, y miniaturas; sin
 * flechas laterales ni minimapa, las fotos se pasan con las miniaturas.
 */
function GalleryContent() {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const undivided = useTripStore((state) => isUndivided(state.trip.chapters));
  const photo = useTripStore(selectCurrentPhoto);
  const photoIndex = useTripStore((state) => state.photoIndex);
  if (photo === null) return null;

  const total = stop.photos.length;

  return (
    // En móvil el visor pinta bajo la muesca (`MobileTopBar`): los márgenes la
    // esquivan y sin ella se quedan como están.
    <div className="relative flex h-full flex-col pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pr-[calc(0.75rem+env(safe-area-inset-right,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pl-[calc(0.75rem+env(safe-area-inset-left,0px))] gallery-wide:pt-6 gallery-wide:pr-0 gallery-wide:pb-16 gallery-wide:pl-0">
      <header className="flex shrink-0 items-start justify-between gap-3 gallery-wide:mr-6 gallery-wide:ml-24 gallery-wide:h-12 gallery-wide:items-center">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 leading-[normal] gallery-wide:flex-nowrap gallery-wide:gap-[18px]">
          <span
            className="w-full font-mono text-[10px] tracking-[0.12em] uppercase gallery-wide:w-auto gallery-wide:shrink-0 gallery-wide:text-[11px] gallery-wide:whitespace-nowrap"
            style={{ color: chapter.color }}
          >
            {undivided ? null : chapter.title}
          </span>
          <h1 className="min-w-0 truncate font-serif text-2xl leading-[1.05] font-medium text-title gallery-wide:text-[28px]">
            {stop.name}
          </h1>
          <span
            aria-live="polite"
            aria-atomic="true"
            className="shrink-0 font-mono text-[11px] text-muted gallery-wide:text-xs"
          >
            {galleryCounter(photoIndex, total)}
          </span>
        </div>
        {/* En móvil, solo el icono, como los botones del mapa. */}
        <button
          type="button"
          aria-keyshortcuts="Escape"
          onClick={() => tripStore.getState().closeGallery()}
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center gap-2.5 rounded-[3px] border border-white/12 text-[13px] leading-[normal] font-medium hover:border-white/14 hover:bg-[#19242A] md:rounded-full md:border-title md:bg-title md:text-basalt md:hover:border-white md:hover:bg-white gallery-wide:w-auto gallery-wide:px-4"
        >
          <CloseIcon />
          <span className="sr-only gallery-wide:not-sr-only">Volver al mapa</span>
          <kbd
            aria-hidden="true"
            className="hidden rounded-[2px] border border-basalt/30 px-[5px] py-0.5 font-mono text-[10px] text-basalt/70 gallery-wide:inline"
          >
            Esc
          </kbd>
        </button>
      </header>

      {/* En móvil, foto y pie son un bloque centrado en el hueco: la foto encoge
          para que quepa el pie (que va justo debajo) y se ve entera. En
          escritorio, la foto llena el hueco, centrada, y el pie va en su fila. */}
      <figure className="mt-3 flex min-h-0 flex-1 flex-col justify-center gallery-wide:mt-6 gallery-wide:justify-start">
        <div className="contents gallery-wide:flex gallery-wide:min-h-0 gallery-wide:flex-1 gallery-wide:items-center gallery-wide:justify-center gallery-wide:px-24">
          {/* Entera, sin recortar: aquí no hace falta el encuadre (`focus`). La
              proporción reserva su sitio mientras carga. */}
          <div
            data-photo-box
            tabIndex={-1}
            className="relative min-h-0 overflow-hidden rounded-[2px] gallery-wide:h-(--photo-h) gallery-wide:max-h-full gallery-wide:w-(--photo-w) gallery-wide:max-w-full gallery-wide:min-w-0"
            style={{ aspectRatio: `${photo.width} / ${photo.height}`, '--photo-w': `${photo.width}px`, '--photo-h': `${photo.height}px` } as CSSProperties}
          >
            <PhotoImage key={photo.src} photo={photo} alt={photoAlt(photo, stop.name)} fit="object-contain" />
          </div>
        </div>
        {/* Siempre está, aunque no haya pie, para que las miniaturas no salten.
            En escritorio se para antes del minimapa: su ancho más el margen
            derecho y un hueco igual. Si el pie no cabe en su fila (en
            escritorio estrecho), la fila crece y la foto encoge; el relleno de
            abajo lo separa del anillo de la miniatura activa. */}
        <figcaption className={`mt-3 flex shrink-0 flex-wrap items-baseline gap-x-4 gap-y-1 gallery-wide:mt-5 gallery-wide:mr-[calc(var(--minimap-w)+48px)] gallery-wide:ml-24 ${total > 1 ? 'gallery-wide:min-h-14' : 'gallery-wide:min-h-32'} gallery-wide:content-start gallery-wide:pb-3`}>
          {photo.caption !== undefined && (
            <span className="text-sm leading-[normal] text-ui gallery-wide:text-base">
              {photo.caption}
            </span>
          )}
          {photo.date !== undefined && (
            <time
              dateTime={photo.date}
              className="font-mono text-[11px] leading-[normal] text-muted gallery-wide:text-xs"
            >
              {formatDateRange(photo.date)}
            </time>
          )}
        </figcaption>
      </figure>

      {/* Con una sola foto no hay a dónde pasar. */}
      {total > 1 && <StepButton direction="prev" enabled={photoIndex > 0} />}
      {total > 1 && <StepButton direction="next" enabled={photoIndex < total - 1} />}
      <GalleryThumbs />
      <GalleryMinimap />
    </div>
  );
}
