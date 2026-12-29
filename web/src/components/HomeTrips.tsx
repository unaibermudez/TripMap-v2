import { useCallback, useEffect, useRef, useState, type MouseEvent, type Ref } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '@/lib/buttonClass';
import { useSnapCarousel } from '@/components/useSnapCarousel';
import { entryCover, entryWhen, type CatalogEntry } from '@/lib/catalog';
import { coverPath } from '@/lib/catalogCover';
import type { HomeTrip } from '@/lib/home';
import { thumbSrc } from '@/lib/photos';

/** El botón principal de la tarjeta, al que va el foco al elegir un viaje con el teclado. */
export const OPEN_TRIP_ID = 'home-open-trip';

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const counts = (entry: CatalogEntry): string => `${plural(entry.days, 'día', 'días')} · ${plural(entry.stops, 'parada', 'paradas')}`;

function Kind({ kind }: { kind: HomeTrip['kind'] }) {
  return <span className={`font-semibold ${kind === 'journey' ? 'text-accent' : 'text-warn'}`}>{kind === 'journey' ? 'Viaje hecho' : 'Itinerario'}</span>;
}

/**
 * La foto del viaje en miniatura, que no se pide hasta que está cerca de verse (la carga diferida del
 * navegador se adelanta mucho). Sin foto, el dibujo de su ruta.
 */
function Thumb({ entry, className }: { entry: CatalogEntry; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const cover = entryCover(entry);

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((seen) => seen.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '100px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <span ref={ref} className={`block shrink-0 overflow-hidden bg-raised ${className}`}>
      {cover === null ? (
        <svg viewBox="0 0 88 64" aria-hidden="true" className="size-full text-muted">
          <path d={coverPath(entry.trace, 88, 64, 10)?.d ?? ''} fill="none" stroke="currentColor" strokeWidth={2} />
        </svg>
      ) : near ? (
        <img
          src={thumbSrc(cover.src)}
          alt=""
          width={cover.width}
          height={cover.height}
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          style={cover.focus === null ? undefined : { objectPosition: cover.focus }}
        />
      ) : null}
    </span>
  );
}

/** Las filas del catálogo: elegir una cambia el mapa. */
export function TripRows({ trips, selected, onPreview, onCancel, onSelect }: {
  trips: HomeTrip[];
  selected: string | undefined;
  /** Al pasar o enfocar: el cambio espera un poco. */
  onPreview: (slug: string) => void;
  onCancel: () => void;
  onSelect: (slug: string, byKeyboard: boolean) => void;
}) {
  return (
    <ul>
      {trips.map(({ entry, kind }) => (
        <li key={entry.id}>
          <button
            type="button"
            aria-current={entry.slug === selected ? 'true' : undefined}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') onPreview(entry.slug);
            }}
            onPointerLeave={onCancel}
            onFocus={() => onPreview(entry.slug)}
            onClick={(event) => onSelect(entry.slug, event.detail === 0)}
            className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left -outline-offset-2 hover:bg-white/5 aria-[current=true]:bg-raised-2 aria-[current=true]:shadow-[inset_3px_0_0_var(--color-accent)]"
          >
            <Thumb entry={entry} className="h-16 w-[88px] rounded-[10px]" />
            <span className="min-w-0">
              <span className="block font-serif text-[19px] leading-tight text-title">{entry.title}</span>
              <span className="block text-[12.5px] text-muted">
                <Kind kind={kind} /> · {counts(entry)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface CardProps {
  trip: HomeTrip;
  onDuplicate: (slug: string) => void;
}

function CardActions({ trip: { entry, kind }, onDuplicate, active = true, className }: CardProps & { active?: boolean; className: string }) {
  const pill = 'rounded-full! max-md:h-12! max-md:flex-1 max-md:px-2!';
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      <Link
        id={active ? OPEN_TRIP_ID : undefined}
        tabIndex={active ? undefined : -1}
        to={`/t/${entry.slug}`}
        className={`${buttonClasses('primary', 'lg')} ${pill} ${kind === 'template' ? 'border-warn! bg-warn!' : ''}`}
      >
        {kind === 'journey' ? 'Abrir el viaje' : 'Ver el itinerario'}
      </Link>
      {kind === 'template' ? (
        <button type="button" tabIndex={active ? undefined : -1} onClick={() => onDuplicate(entry.slug)} className={`${buttonClasses('secondary', 'lg')} ${pill}`}>
          Copiar y editar
        </button>
      ) : null}
    </div>
  );
}

/** La tarjeta del viaje elegido, sobre el mapa de escritorio. */
export function TripFeature({ trip, onDuplicate, ref }: CardProps & { ref: Ref<HTMLElement> }) {
  const { entry, kind } = trip;
  return (
    <article ref={ref} data-slug={entry.slug} aria-labelledby="home-feature-title" className="absolute bottom-9 left-6 flex w-[min(470px,calc(100%-3rem))] gap-4 rounded-2xl border border-line bg-plate p-4 wide:bottom-6">
      <Thumb key={entry.id} entry={entry} className="size-[132px] rounded-[10px] max-lg:size-24 [@media(max-height:600px)]:hidden" />
      <div className="min-w-0">
        <h2 id="home-feature-title" className="font-serif text-[28px] leading-tight font-medium text-title">
          {entry.title}
        </h2>
        <p className="text-sm text-muted">
          {kind === 'journey' ? entryWhen(entry) : <Kind kind={kind} />} · {counts(entry)}
        </p>
        {entry.description === null ? null : <p className="mt-1.5 line-clamp-2 text-[13px] text-body [@media(max-height:600px)]:hidden">{entry.description}</p>}
        <CardActions trip={trip} onDuplicate={onDuplicate} className="mt-2.5" />
      </div>
    </article>
  );
}

/** Las tarjetas de móvil: deslizar cambia el viaje elegido. */
export function TripCards({ trips, current, onSelect, onDuplicate }: {
  trips: HomeTrip[];
  current: number;
  onSelect: (slug: string) => void;
  onDuplicate: (slug: string) => void;
}) {
  const settle = useCallback(
    (index: number) => {
      const slug = trips[index]?.entry.slug;
      if (slug !== undefined) onSelect(slug);
    },
    [trips, onSelect],
  );
  const { scroller, centered, handlers } = useSnapCarousel(current, settle);

  /** La que se ve en el centro responde aunque acabe de llegar; tocar una que asoma solo la elige. */
  const press = (event: MouseEvent, index: number) => {
    if (index === current) return;
    if (index !== centered()) {
      event.preventDefault();
      event.stopPropagation();
    }
    settle(index);
  };

  return (
    <div
      ref={scroller}
      data-testid="home-carousel"
      {...handlers}
      className="relative flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]"
    >
      {trips.map((trip, index) => (
        // Con el teclado solo se llega a la elegida; a las demás, deslizando o desde la lista.
        <article
          key={trip.entry.id}
          data-idle={index === current ? undefined : ''}
          onClickCapture={(event) => press(event, index)}
          aria-label={trip.entry.title}
          className={`flex w-[calc(100%-2rem)] max-w-[420px] shrink-0 snap-center flex-col rounded-[18px] border bg-plate p-3 ${index === current ? 'border-line' : 'border-hairline'}`}
        >
          <div className="flex gap-3">
            <Thumb entry={trip.entry} className="size-[92px] rounded-xl" />
            <div className="min-w-0">
              <h2 className="line-clamp-2 font-serif text-2xl leading-tight font-medium text-title">{trip.entry.title}</h2>
              <p className="text-xs">
                <Kind kind={trip.kind} />
              </p>
              <p className="text-[13px] text-muted">{counts(trip.entry)}</p>
            </div>
          </div>
          <CardActions trip={trip} onDuplicate={onDuplicate} active={index === current} className="mt-auto pt-2.5" />
        </article>
      ))}
    </div>
  );
}
