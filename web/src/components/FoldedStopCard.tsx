import { Arrow } from '@/components/Arrow';
import { StopCardBody } from '@/components/StopCardBody';
import { STOP_TITLE_ID } from '@/components/StopDetail';
import { useTripStore, useTripStoreApi } from '@/components/TripStoreProvider';
import { useStopSteps } from '@/components/useStopSteps';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';

const STEP =
  'flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-plate text-title shadow-[0_4px_16px_rgb(0_0_0/0.35)] aria-disabled:cursor-default aria-disabled:text-muted';

/**
 * Con el panel plegado, la parada activa en una tarjeta como la del móvil, abajo
 * a la izquierda. Sin carrusel, que con ratón no se desliza: dos botones.
 * Pulsar la tarjeta despliega el panel.
 */
export function FoldedStopCard({ distances }: { distances: Record<string, number> }) {
  const tripStore = useTripStoreApi();
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const index = useTripStore((state) => state.currentStopIndex);
  const total = useTripStore((state) => state.trip.stops.length);
  const isIntro = useTripStore((state) => state.isIntro);
  const { back, next, showWholeTrip } = useStopSteps();
  // En la portada no hay nada antes.
  const previous = isIntro ? null : back;
  const nextLabel = next === null ? 'Ver el viaje entero' : `Siguiente parada: ${next.name}`;

  const open = () => {
    const state = tripStore.getState();
    state.openStory();
    state.setPanelFolded(false);
    // La tarjeta se va y el foco se iría con ella: pasa al título del relato.
    requestAnimationFrame(() => document.getElementById(STOP_TITLE_ID)?.focus({ preventScroll: true }));
  };

  return (
    <nav aria-label="Paradas del viaje" className="absolute bottom-8 left-4 z-[3] flex items-center gap-2.5">
      <button
        type="button"
        aria-label={`Abrir el relato de ${stop.name}`}
        aria-describedby={`card-${stop.id}`}
        onClick={open}
        className="flex h-[136px] w-[420px] cursor-pointer overflow-hidden rounded-[18px] border bg-plate text-left shadow-[0_4px_16px_rgb(0_0_0/0.35)] -outline-offset-2"
        style={{ borderColor: chapter.color }}
      >
        <StopCardBody stop={stop} index={index} total={total} distance={distances[stop.id]} />
      </button>
      <button
        type="button"
        aria-label={previous?.label ?? 'Anterior'}
        title={previous?.label}
        // `aria-disabled` y no `disabled`: al llegar al extremo no pierde el foco.
        aria-disabled={previous === null}
        onClick={previous?.run}
        className={STEP}
      >
        <Arrow direction="prev" size={22} />
      </button>
      <button
        type="button"
        aria-label={nextLabel}
        title={nextLabel}
        // Desde la portada `next` empezaría por la primera, que es la que ya se ve.
        onClick={next === null ? showWholeTrip : () => tripStore.getState().goToStop(index + 1)}
        className={STEP}
      >
        <Arrow direction="next" size={22} />
      </button>
    </nav>
  );
}
