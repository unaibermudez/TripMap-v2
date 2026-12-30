import { useEffect } from 'react';
import { Link } from 'react-router';
import { SHEET } from '@/components/BottomSheet';
import { useNewTripClick, NEW_TRIP } from '@/components/NewTrip';
import { PhotoImage } from '@/components/PhotoImage';
import { ShareTripButton, useCanShare } from '@/components/Share';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useCreateExit } from '@/components/useCreateExit';
import { lastPhoto, lastPhotoCaption } from '@/lib/ending';
import { endSummary, photoAlt } from '@/lib/panelText';

/** El título del cierre, a donde va el foco al llegar al final. */
export const END_TITLE_ID = 'end-title';

const EXIT = 'flex h-12 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-base font-semibold no-underline';
const PRIMARY = `${EXIT} bg-title text-basalt hover:opacity-90`;
const SECONDARY = `${EXIT} border border-line text-title hover:bg-white/5`;

/**
 * El cierre del viaje: cuánto se ha recorrido, la última foto y las salidas. Las
 * salidas se pueden pulsar desde el principio; la foto entra cuando el trazado
 * ya está dibujado.
 */
export function TripEnd({ mobile = false }: { mobile?: boolean }) {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const hasIntro = useTripStore((state) => state.hasIntro);
  const isPhotoShown = useTripStore((state) => state.ending === 'revealing' || state.ending === 'done');
  const canShare = useCanShare();
  const create = useCreateExit();
  const newTrip = useNewTripClick();

  // El foco va al título una vez, al entrar: así un lector lo anuncia.
  useEffect(() => document.getElementById(END_TITLE_ID)?.focus({ preventScroll: true }), []);

  const { title, chapters, dates } = endSummary(trip);
  const last = lastPhoto(trip);
  // En el móvil, con foto no hay sitio para las fechas: los capítulos van con las cifras.
  const isShort = mobile && last !== null;
  const detail = isShort ? '' : [chapters, dates].filter((part) => part !== undefined).join(' · ');
  const restart = () => {
    const state = tripStore.getState();
    if (state.hasIntro) state.showIntro();
    else state.goToStop(0);
  };

  return (
    <section aria-labelledby={END_TITLE_ID} className="pb-4">
      <div className="px-4 pt-2 wrap-anywhere max-md:pt-5">
        <h2
          id={END_TITLE_ID}
          tabIndex={-1}
          className="font-serif text-[26px] leading-[1.15] font-medium text-title outline-none md:text-[30px]"
        >
          Aquí termina {trip.title}
        </h2>
        <p className={mobile ? `mt-1 text-[15px] ${isShort ? 'text-secondary-strong' : 'text-title'}` : 'mt-2 font-serif text-base font-semibold text-title'}>
          {isShort && chapters !== undefined ? `${title}, ${chapters}` : title}
        </p>
        {detail !== '' && <p className="text-[15px] text-secondary-strong">{detail}</p>}
      </div>

      {last !== null && (
        <figure className="mt-3">
          <div data-photo-box="" tabIndex={-1} className="relative h-[196px] overflow-hidden bg-raised outline-none md:h-[306px]">
            <div
              className={`absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none ${isPhotoShown ? '' : 'opacity-0'}`}
            >
              <PhotoImage key={last.photo.src} photo={last.photo} alt={photoAlt(last.photo, last.stop.name)} fit="object-cover" />
            </div>
          </div>
          <figcaption
            className={`px-4 pt-2 text-[13px] text-secondary-strong transition-opacity duration-500 motion-reduce:transition-none ${isPhotoShown ? '' : 'opacity-0'}`}
          >
            {lastPhotoCaption(trip.startDate, last.stop)}
          </figcaption>
        </figure>
      )}

      <div className={`flex flex-col items-center gap-2 px-4 ${last === null ? 'pt-3' : 'pt-3 md:pt-5'}`}>
        {canShare && <ShareTripButton label="Compartir el viaje" className={PRIMARY} />}
        {create === 'new' && (
          <Link to={NEW_TRIP} onClick={newTrip} className={SECONDARY}>
            Contar el tuyo
          </Link>
        )}
        {create === 'register' && (
          <Link to="/registro" className={SECONDARY}>
            Contar el tuyo
          </Link>
        )}
        {create !== null && !mobile && (
          <p className="text-center text-[15px] text-secondary-strong">Tus paradas y tus fotos, sobre el mismo mapa.</p>
        )}
        <button
          type="button"
          onClick={restart}
          className="min-h-11 cursor-pointer px-3 text-sm text-secondary-strong underline underline-offset-2 hover:text-title"
        >
          {hasIntro ? 'Volver a la portada' : 'Volver al principio'}
        </button>
      </div>
    </section>
  );
}

/** El cierre en el móvil, en una hoja sobre el viaje entero. */
export function EndSheet() {
  const tripStore = useTripStoreApi();
  return (
    // Un toque en la hoja también salta el dibujo.
    <div onPointerDown={() => tripStore.getState().arrive()} className={SHEET}>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <TripEnd mobile />
      </div>
    </div>
  );
}
