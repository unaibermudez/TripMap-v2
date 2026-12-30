import type { ReactNode } from 'react';
import { ChapterStart } from '@/components/ChapterStart';
import { Markdown } from '@/components/Markdown';
import { ShareStopButton } from '@/components/Share';
import { StopHero, type StopHeroProps } from '@/components/StopHero';
import { Arrow } from '@/components/Arrow';
import { TripEnd } from '@/components/TripEnd';
import { useTripStore } from '@/components/TripStoreProvider';
import { useStopSteps } from '@/components/useStopSteps';
import { readableTextOn } from '@/lib/color';
import { mapsUrl } from '@/lib/mapsLink';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';

/** El título del relato, a donde va el foco al cambiar de parada. */
export const STOP_TITLE_ID = 'stop-title';

interface StopDetailProps extends StopHeroProps {
  /** Entre el capítulo y la foto: en el panel, qué parada es. */
  header?: ReactNode;
  afterPhoto?: ReactNode;
}

/** La parada actual: el capítulo si empieza, la foto, el relato y el final del viaje. */
export function StopDetail({ header, afterPhoto, ...hero }: StopDetailProps) {
  const stop = useTripStore(selectCurrentStop);

  return (
    <>
      {/* En el panel manda la foto: va arriba del todo, y el capítulo, bajo el nombre. */}
      {hero.swipeable ? header : <StopHero {...hero} />}
      {hero.swipeable ? <StopHero {...hero} /> : header}
      {afterPhoto}
      <ChapterStart compact={hero.swipeable === true} />
      <div className="px-4 pt-4 pb-6 wrap-anywhere">
        <h2 id={STOP_TITLE_ID} tabIndex={-1} className="text-[19px] leading-[25px] font-semibold text-title outline-none">
          {stop.title}
        </h2>
        <div className="mt-2.5">
          <Markdown body={stop.body} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <a
            href={mapsUrl(stop.coords)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${stop.name} en Google Maps (en otra pestaña)`}
            className="inline-flex min-h-12 items-center gap-2 rounded-full border border-line px-5 text-[15px] font-semibold text-title no-underline hover:bg-white/5"
          >
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round">
              <path d="M8 14.5S13 9.9 13 6.4a5 5 0 0 0-10 0C3 9.9 8 14.5 8 14.5Z" />
              <circle cx={8} cy={6.4} r={1.7} />
            </svg>
            Abrir en Maps
          </a>
          <ShareStopButton id={stop.id} name={stop.name} />
        </div>
        <TripEnd />
      </div>
    </>
  );
}

/** El pie del detalle: «Anterior», si lo hay, y «Siguiente». */
export function StopDetailFooter() {
  const chapter = useTripStore(selectCurrentChapter);
  const { back, next, showWholeTrip } = useStopSteps();

  return (
    <div className="flex shrink-0 gap-2.5 border-t border-hairline px-4 pt-2.5 pb-3.5">
      {back !== null && (
        <button
          type="button"
          aria-label={back.label}
          title={`${back.label} (←)`}
          onClick={back.run}
          className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-raised-2 text-title"
        >
          <Arrow direction="prev" size={22} />
        </button>
      )}
      <button
        type="button"
        {...(next === null ? {} : { 'aria-label': `Siguiente parada: ${next.name}` })}
        {...(next === null ? {} : { title: `Siguiente parada: ${next.name} (→)` })}
        onClick={next === null ? showWholeTrip : next.run}
        className="flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full pr-[18px] pl-5 text-left text-base font-semibold"
        style={{ backgroundColor: chapter.color, color: readableTextOn(chapter.color) }}
      >
        <span className="min-w-0 flex-1 truncate">{next === null ? 'Ver el viaje entero' : next.name}</span>
        <Arrow direction="next" size={22} />
      </button>
    </div>
  );
}
