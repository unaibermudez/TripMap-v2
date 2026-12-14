import { endSummary } from '@/lib/panelText';
import { selectCurrentChapter } from '@/lib/store';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';

/**
 * El cierre del viaje, debajo del relato de la última parada: cuánto se ha
 * recorrido y a dónde ir ahora. La acción principal, ver el viaje entero, la
 * lleva el botón de siempre (`StopNav`); aquí va la otra, volver a empezar.
 */
export function TripEnd() {
  const tripStore = useTripStoreApi();
  const trip = useTripStore((state) => state.trip);
  const currentStopIndex = useTripStore((state) => state.currentStopIndex);
  const hasIntro = useTripStore((state) => state.hasIntro);
  const chapter = useTripStore(selectCurrentChapter);
  if (currentStopIndex !== trip.stops.length - 1) return null;

  const { title, detail } = endSummary(trip);
  const restart = () => {
    const state = tripStore.getState();
    if (state.hasIntro) state.showIntro();
    else state.goToStop(0);
  };

  return (
    <section
      aria-label="Fin del viaje"
      className="mt-6 flex flex-col gap-2.5 rounded-[4px] border px-5 pt-5 pb-5"
      style={{
        backgroundColor: `color-mix(in srgb, ${chapter.color} 7%, transparent)`,
        borderColor: `color-mix(in srgb, ${chapter.color} 35%, transparent)`,
      }}
    >
      <p
        className="font-mono text-[10px] leading-[1.3] tracking-[0.16em] uppercase md:text-[11px]"
        style={{ color: chapter.color }}
      >
        Fin del viaje
      </p>
      <p className="font-serif text-[26px] leading-[1.1] font-medium text-title md:text-[30px]">
        {title}
      </p>
      <p className="text-sm text-secondary-strong">{detail}</p>
      <button
        type="button"
        onClick={restart}
        className="mt-1.5 flex h-12 cursor-pointer items-center justify-center rounded-[3px] border border-white/18 text-[15px] font-semibold text-title hover:bg-white/5"
      >
        {hasIntro ? 'Volver a la portada' : 'Volver al principio'}
      </button>
    </section>
  );
}
