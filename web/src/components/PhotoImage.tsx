import { useState } from 'react';
import { useTripStoreApi } from '@/components/TripStoreProvider';
import { withBase } from '@/lib/assets';
import { photoSource, thumbSrc } from '@/lib/photos';
import { photoToPreload, savesData, type Connection } from '@/lib/preload';
import type { Photo } from '@/lib/schema';
import type { TripState } from '@/lib/store';

function preloadNeighbour(state: TripState) {
  const { connection } = navigator as Navigator & { connection?: Connection };
  const next = savesData(connection) ? null : photoToPreload(state);
  if (next === null) return;
  // Con la galería abierta también carga la foto de detrás: el hueco lo dice el store, no quien avisa.
  const image = new Image();
  image.fetchPriority = 'low';
  Object.assign(image, photoSource(next, state.isGalleryOpen ? 'gallery' : 'hero'));
}

interface PhotoImageProps {
  photo: Photo;
  alt: string;
  fit: 'object-cover' | 'object-contain';
  /** Un indicador si la foto tarda más de 300 ms. */
  spinner?: boolean;
  /** Falso en una foto que no se puede enfocar (la vecina de la tira): sin «Reintentar». */
  canRetry?: boolean;
  onLoad?: () => void;
}

/**
 * La foto grande llenando su caja (que ha de ser `relative`, con
 * `data-photo-box` y `tabIndex={-1}`), con la miniatura debajo mientras llega. Se monta con la foto como `key`: la carga y el error
 * son de esa foto. Sin miniatura se pinta como cualquier imagen.
 */
export function PhotoImage({ photo, alt, fit, spinner = false, canRetry = true, onLoad }: PhotoImageProps) {
  const tripStore = useTripStoreApi();
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const thumb = thumbSrc(photo.src);
  const hasThumb = thumb !== photo.src;
  const box = `absolute inset-0 block size-full ${fit}`;
  const { sizes, srcset, src } = photoSource(photo, fit === 'object-contain' ? 'gallery' : 'hero');
  const style = { objectPosition: fit === 'object-cover' ? photo.focus : undefined };

  return (
    <>
      {hasThumb && <img key={`thumb-${attempt}`} src={withBase(thumb)} alt="" className={box} style={style} />}
      <img
        key={attempt}
        sizes={sizes}
        srcSet={srcset}
        src={src}
        alt={alt}
        decoding="async"
        onLoad={() => {
          setStatus('loaded');
          preloadNeighbour(tripStore.getState());
          onLoad?.();
        }}
        onError={() => setStatus('failed')}
        className={`${box} ${
          hasThumb ? `transition-opacity duration-150 motion-reduce:transition-none ${status === 'loaded' ? '' : 'opacity-0'}` : ''
        } ${status === 'failed' ? 'invisible' : ''}`}
        style={style}
      />
      {spinner && status === 'loading' && <span aria-hidden="true" className="photo-spinner" />}
      {/* Por encima del botón de la galería, que puede cubrir la foto entera. En
          la hoja y el panel va arriba: el centro sigue abriendo la galería. */}
      <div
        className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center gap-1 p-2 text-center ${
          fit === 'object-cover' ? 'justify-start' : 'justify-center'
        }`}
      >
        {/* La región está desde el principio: insertada ya con texto puede no anunciarse. */}
        <div role="status">
          {status === 'failed' && (
            <p className="rounded-sm bg-basalt/80 px-2 py-1 text-[13px] text-ui">No se ha podido cargar la foto</p>
          )}
        </div>
        {status === 'failed' && canRetry && (
          <button
            type="button"
            onClick={(event) => {
              // El botón se desmonta: sin esto el foco caería a `body`.
              event.currentTarget.closest<HTMLElement>('[data-photo-box]')?.focus({ preventScroll: true });
              setStatus('loading');
              setAttempt(attempt + 1);
            }}
            className="pointer-events-auto h-11 cursor-pointer rounded-full bg-raised-2 px-5 text-sm font-semibold text-title"
          >
            Reintentar
          </button>
        )}
      </div>
    </>
  );
}
