import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Arrow } from '@/components/Arrow';
import { flyPhoto, reducedMotion } from '@/components/flyPhoto';
import { PhotoImage } from '@/components/PhotoImage';
import { STOP_PANEL_CONTENT_ID } from '@/components/StopPanel';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useViewportHeight, useViewportWidth } from '@/components/useIsMobile';
import { usePhotoGestures } from '@/components/usePhotoGestures';
import { withBase } from '@/lib/assets';
import { formatDateRange } from '@/lib/dates';
import { isMobileWidth, type Size } from '@/lib/layout';
import { photoAlt } from '@/lib/panelText';
import { fitSize } from '@/lib/photoGestures';
import { photoSource, thumbSrc } from '@/lib/photos';
import { savesData, type Connection } from '@/lib/preload';
import { selectCurrentStop, selectNextPhotoStopIndex } from '@/lib/store';

/** El botón que abre las fotos en la hoja o el panel: de él sale la foto y a él vuelve. */
export const OPEN_PHOTOS = '[data-open-photos]';

const boxOnScreen = (view: Size, fit: Size) => ({
  left: (view.width - fit.width) / 2,
  top: (view.height - fit.height) / 2,
  ...fit,
});

/** La foto de la hoja, si se ve al menos la mitad. */
function heroBox(): DOMRect | null {
  const box = document.querySelector(OPEN_PHOTOS)?.parentElement;
  if (!box) return null;
  const rect = box.getBoundingClientRect();
  const scroller = document.getElementById(STOP_PANEL_CONTENT_ID)?.getBoundingClientRect();
  if (scroller !== undefined) {
    const visible = Math.min(rect.bottom, scroller.bottom) - Math.max(rect.top, scroller.top);
    if (visible < rect.height / 2) return null;
  }
  return rect;
}

const loadedSrc = (box: Element | null | undefined, fallback: string): string =>
  [...(box?.querySelectorAll('img') ?? [])].reverse().find((image) => image.complete && image.naturalWidth > 0)
    ?.currentSrc ?? fallback;

/** Entre fotos se desliza; la barra de arriba y la de abajo flotan sobre ella. */
const BAR =
  'absolute inset-x-0 bg-plate/80 transition-opacity duration-150 motion-reduce:transition-none has-focus-visible:pointer-events-auto has-focus-visible:opacity-100';
const SIDE_ARROW =
  'pointer-events-none absolute top-1/2 flex size-12 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-plate/80 text-title opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100';

/**
 * Las fotos en móvil (y en móvil apaisado): a sangre y manejadas con los gestos
 * de la galería del teléfono (`usePhotoGestures`).
 */
export function PhotoViewer() {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const index = useTripStore((state) => state.photoIndex);
  const step = useTripStore((state) => state.photoStep);
  const nextIndex = useTripStore(selectNextPhotoStopIndex);
  const trip = useTripStore((state) => state.trip);
  const view = { width: useViewportWidth(), height: useViewportHeight() };
  const track = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  /** Las que ya han estado delante: de vecinas se pintan enteras sin pedir nada. */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  /** Las ampliadas alguna vez: cargan la grande encima de la variante. */
  const [sharp, setSharp] = useState<ReadonlySet<string>>(new Set());

  const photo = stop.photos[index];
  const captionRef = useCallback((element: HTMLParagraphElement) => {
    // Si la foto a la que se pasa no tiene pie, el foco no se queda en el aire.
    return () => {
      if (document.activeElement === element) closeButton.current?.focus({ preventScroll: true });
    };
  }, []);
  const total = stop.photos.length;
  const key = `${stop.id} ${photo?.src ?? ''}`;
  const { controls, zoomed, handlers } = usePhotoGestures(
    { track, backdrop },
    {
      photoKey: key,
      view,
      fit: photo === undefined ? view : fitSize(photo, view),
      hasPrevious: index > 0,
      hasNext: index < total - 1,
      onStep: (to) => tripStore.getState().setPhoto(tripStore.getState().photoIndex + to),
      onClose: () => tripStore.getState().closeGallery(),
    },
  );
  // Cada pie se lee desde arriba. El párrafo es el mismo, para no perder el foco.
  useLayoutEffect(() => {
    const element = root.current?.querySelector('[data-scroll]');
    if (element) element.scrollTop = 0;
  }, [key]);

  if (zoomed && photo !== undefined && !sharp.has(photo.src)) setSharp(new Set(sharp).add(photo.src));

  // Safari amplía la página con el pellizco aunque haya `touch-action`, y sin
  // cancelar `touchmove` el navegador hace un «fling» que se come el toque siguiente.
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const cancel = (event: Event) => {
      // El pie largo se desplaza con un dedo; el corto no, o el gesto pasaría a
      // la página («tirar para recargar»).
      const scrolls = 'touches' in event && (event as TouchEvent).touches.length === 1;
      const caption = (event.target as Element).closest('[data-scroll]');
      if (scrolls && caption !== null && caption.scrollHeight > caption.clientHeight) return;
      event.preventDefault();
    };
    const types = ['touchmove', 'gesturestart', 'gesturechange'];
    for (const type of types) element.addEventListener(type, cancel, { passive: false });
    return () => types.forEach((type) => element.removeEventListener(type, cancel));
  }, []);

  // Al abrir, la foto crece desde la de la hoja; al cerrar, vuelve a ella.
  useLayoutEffect(() => {
    const element = root.current;
    const slides = track.current;
    if (element === null || slides === null || reducedMotion()) return;
    const onScreen = () => {
      const state = tripStore.getState();
      const shown = selectCurrentStop(state).photos[state.photoIndex];
      const size = { width: window.innerWidth, height: window.innerHeight };
      return shown === undefined ? null : { src: withBase(thumbSrc(shown.src)), box: boxOnScreen(size, fitSize(shown, size)) };
    };
    const from = heroBox();
    const target = onScreen();
    let land: (() => void) | undefined;
    if (from !== null && target !== null) {
      slides.style.visibility = 'hidden';
      backdrop.current?.animate([{ opacity: 0 }, { opacity: 1 }], 220);
      const hero = document.querySelector(OPEN_PHOTOS)?.parentElement;
      land = flyPhoto(element, loadedSrc(hero, target.src), from, target.box, () => (slides.style.visibility = ''));
    }
    return () => {
      land?.();
      const state = tripStore.getState();
      // Con la galería aún abierta, lo que se desmonta es otra cosa (un giro a escritorio).
      const leaving = onScreen();
      if (state.isGalleryOpen || leaving === null) return;
      const current = slides.querySelector('[data-current]');
      const src = loadedSrc(current, leaving.src);
      // Sale de donde está: ampliada o arrastrada no está en el centro.
      const start = current?.getBoundingClientRect() ?? leaving.box;
      // Dos fotogramas: para entonces el diálogo está cerrado y la hoja, en la parada que toca.
      requestAnimationFrame(() => requestAnimationFrame(() => flyPhoto(document.body, src, start, heroBox())));
    };
  }, [tripStore]);

  if (photo === undefined) return null;

  const isLast = index === total - 1;
  const next = nextIndex === null ? undefined : trip.stops[nextIndex];
  const chapter = trip.chapters.find((candidate) => candidate.id === (next ?? stop).chapterId);
  const hidden = controls ? '' : 'pointer-events-none opacity-0';
  const { connection } = navigator as Navigator & { connection?: Connection };

  return (
    <div ref={root} className="relative size-full touch-none overflow-hidden select-none [-webkit-touch-callout:none]">
      <div ref={backdrop} className="absolute inset-0 bg-[#05080a]" />
      <div data-stage className="absolute inset-0 overflow-hidden" {...handlers}>
        <div ref={track} className="absolute inset-0">
          {[-1, 0, 1].map((offset) => {
            const item = stop.photos[index + offset];
            if (item === undefined) return null;
            const isCurrent = offset === 0;
            // Solo se adelanta la vecina hacia la que se va, y cuando la actual ha terminado.
            const full = isCurrent || seen.has(item.src) || (seen.has(photo.src) && offset === step && !savesData(connection));
            const fit = fitSize(item, view);
            return (
              <div
                key={`${stop.id} ${index + offset}`}
                aria-hidden={isCurrent ? undefined : true}
                inert={!isCurrent}
                className="absolute inset-y-0 w-full"
                style={{ left: `${offset * 100}%` }}
              >
                <div
                  data-photo-box={isCurrent ? '' : undefined}
                  data-slide
                  data-current={isCurrent ? '' : undefined}
                  tabIndex={-1}
                  className="absolute"
                  style={boxOnScreen(view, fit)}
                >
                  {full ? (
                    <PhotoImage
                      key={item.src}
                      photo={item}
                      alt={isCurrent ? photoAlt(item, stop.name) : ''}
                      fit="object-contain"
                      spinner
                      onLoad={() => setSeen((previous) => new Set(previous).add(item.src))}
                    />
                  ) : (
                    <img src={withBase(thumbSrc(item.src))} alt="" className="size-full object-contain" />
                  )}
                  {isCurrent && sharp.has(item.src) && item.src !== thumbSrc(item.src) && (
                    <img data-large src={withBase(item.src)} alt="" className="absolute inset-0 size-full object-contain" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <header
        className={`${BAR} ${hidden} top-0 flex items-center gap-2.5 pt-[calc(6px+env(safe-area-inset-top,0px))] pr-[calc(8px+env(safe-area-inset-right,0px))] pb-1.5 pl-[calc(16px+env(safe-area-inset-left,0px))] low:pt-[calc(2px+env(safe-area-inset-top,0px))] low:pb-0.5`}
      >
        <h1 className="min-w-0 flex-1 truncate font-serif text-xl leading-[25px] font-medium text-title">{stop.name}</h1>
        <span aria-live="polite" aria-atomic="true" className="shrink-0 font-mono text-[13px] text-secondary">
          <span className="sr-only">Foto </span>
          {index + 1} de {total}
        </span>
        <button
          ref={closeButton}
          type="button"
          aria-label="Cerrar las fotos"
          onClick={() => tripStore.getState().closeGallery()}
          className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 text-title"
        >
          <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      {total > 1 &&
        ([-1, 1] as const).map((to) => {
          const enabled = to === -1 ? index > 0 : !isLast;
          return (
            <button
              key={to}
              type="button"
              aria-label={to === -1 ? 'Foto anterior' : 'Foto siguiente'}
              aria-disabled={enabled ? undefined : true}
              onClick={() => tripStore.getState().setPhoto(index + to)}
              className={`${SIDE_ARROW} ${to === -1 ? 'left-3' : 'right-3'} ${
                enabled && controls ? 'keyboard:pointer-events-auto keyboard:opacity-100' : ''
              }`}
            >
              <Arrow direction={to === -1 ? 'prev' : 'next'} />
            </button>
          );
        })}

      <div
        className={`${BAR} ${hidden} bottom-0 pt-2.5 pr-[calc(16px+env(safe-area-inset-right,0px))] pb-[calc(8px+env(safe-area-inset-bottom,0px))] pl-[calc(16px+env(safe-area-inset-left,0px))] low:grid low:grid-cols-[1fr_auto] low:items-center low:gap-x-4 low:pt-1.5`}
      >
        {isLast && (
          <button
            type="button"
            onClick={() => {
              if (next === undefined) return tripStore.getState().closeGallery();
              closeButton.current?.focus({ preventScroll: true });
              tripStore.getState().showNextStopPhotos();
            }}
            className="mx-auto mb-2.5 flex h-12 w-full max-w-[400px] cursor-pointer items-center gap-2.5 rounded-full pr-[18px] pl-5 text-left text-base font-semibold text-basalt low:col-start-2 low:row-start-1 low:m-0 low:w-auto low:max-w-[300px]"
            style={{ background: chapter?.color }}
          >
            <span className="min-w-0 flex-1 truncate">
              {next === undefined
                ? `Última parada: volver ${isMobileWidth(view.width) ? 'a la hoja' : 'al mapa'}`
                : `Siguiente: ${next.name}`}
            </span>
            <Arrow direction="next" />
          </button>
        )}
        <div className="low:col-start-1 low:row-start-1">
          {photo.caption !== undefined && (
            <p
              ref={captionRef}
              data-scroll
              tabIndex={0}
              className="max-h-[30dvh] touch-pan-y overflow-y-auto overscroll-contain text-[15px] leading-5 text-title"
            >
              {photo.caption}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-2.5 text-xs text-secondary">
            {photo.date !== undefined && <time dateTime={photo.date}>{formatDateRange(photo.date)}</time>}
            <Link to="/creditos" target="_blank" className="-my-2.5 inline-flex min-h-11 min-w-11 items-center underline">
              Créditos
            </Link>
          </p>
        </div>
        {total > 1 && (
          <div aria-hidden="true" data-dots className="flex min-h-3.5 flex-wrap items-center justify-center gap-2 landscape:hidden">
            {stop.photos.map((item, i) => (
              <span key={i} className={`rounded-full ${i === index ? 'size-2 bg-white' : 'size-1.5 bg-white/35'}`} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
