import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { withBase } from '@/lib/assets';
import { authorName } from '@/lib/author';
import { entryStats } from '@/lib/catalog';
import { thumbSrc } from '@/lib/photos';
import { tripKind, type PublicTrip } from '@/lib/publicTrips';

const kindLabel = { journey: 'Viaje hecho', template: 'Itinerario' };

const details = (trip: PublicTrip): string => [kindLabel[tripKind(trip)], ...entryStats(trip)].join(', ');

function Photo({ trip, className }: { trip: PublicTrip; className: string }) {
  return (
    <span className={`block shrink-0 overflow-hidden rounded-xl bg-raised-2 ${className}`}>
      {trip.coverSrc === null ? null : (
        <img src={withBase(thumbSrc(trip.coverSrc))} alt="" className="size-full object-cover" style={{ objectPosition: trip.coverFocus ?? undefined }} />
      )}
    </span>
  );
}

/** La tarjeta del viaje tocado (móvil) o, si varios comparten sitio, la lista para elegir uno. */
export function TripPicker({ trips, onClose }: { trips: readonly PublicTrip[]; onClose: () => void }) {
  const card = useRef<HTMLElement>(null);
  const key = trips.map((trip) => trip.slug).join();
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
  }, [key]);
  const [first] = trips;
  if (first === undefined) return null;
  const single = trips.length === 1;
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={single ? first.title : `${trips.length} viajes en este sitio`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      className="absolute inset-x-3 bottom-[calc(2.5rem+env(safe-area-inset-bottom))] z-20 rounded-[18px] border border-line bg-plate p-3 shadow-[0_8px_30px_rgb(0_0_0/0.5)] md:right-auto md:bottom-20 md:left-1/2 md:w-[400px] md:-translate-x-1/2"
    >
      <Button variant="ghost" size="sm" aria-label="Cerrar" onClick={onClose} className="absolute top-1 right-1">
        <Icon name="close" size={18} />
      </Button>
      {single ? (
        <div className="flex gap-3">
          <Photo trip={first} className="size-24" />
          <div className="flex min-w-0 flex-col items-start gap-1">
            <h2 className="pr-10 font-serif text-xl leading-tight font-medium text-title">{first.title}</h2>
            <p className="text-[13px] text-muted">{details(first)}</p>
            {authorName(first) !== undefined && <p className="max-w-full truncate text-[13px] text-body">{authorName(first)}</p>}
            <ButtonLink to={`/t/${first.slug}`} size="sm" className="mt-auto">
              Abrir
            </ButtonLink>
          </div>
        </div>
      ) : (
        <>
          <h2 className="pr-10 pb-2 font-serif text-xl font-medium text-title">{trips.length} viajes en este sitio</h2>
          <ul className="max-h-[40vh] overflow-y-auto">
            {trips.map((trip) => (
              <li key={trip.id}>
                <Link to={`/t/${trip.slug}`} className="flex items-center gap-3 rounded-xl p-1.5 text-title no-underline hover:bg-white/5">
                  <Photo trip={trip} className="size-12" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{trip.title}</span>
                    <span className="block text-[13px] text-muted">{details(trip)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
