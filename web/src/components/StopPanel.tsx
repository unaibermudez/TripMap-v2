import { ChapterStart } from '@/components/ChapterStart';
import { Markdown } from '@/components/Markdown';
import { OverviewChip } from '@/components/OverviewChip';
import { PhotoStrip } from '@/components/PhotoStrip';
import { StopHero } from '@/components/StopHero';
import { StopMeta } from '@/components/StopMeta';
import { StopNav } from '@/components/StopNav';
import { TripEnd } from '@/components/TripEnd';
import { tripProgress } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';
import { useTripStore } from '@/components/TripStoreProvider';

/** El relato, en la tarjeta y en la hoja: el `aria-controls` del asa de móvil. */
export const STOP_PANEL_CONTENT_ID = 'stop-panel-content';

/** La tarjeta flotante, de arriba abajo a la derecha. */
const CARD =
  'top-[var(--margin)] bottom-[var(--margin)] w-[var(--card-w)] rounded-lg border border-line bg-plate/96';
/**
 * Vista general: solo la ficha, que pone su propia placa. Va bajo la barra
 * cuando la barra está en la fila del título (`wide`); por debajo la barra baja
 * a la izquierda y la ficha sube al margen.
 */
const CHIP = 'top-[var(--margin)] w-[var(--chip-w)] wide:top-[var(--chip-top)]';

/**
 * La parada activa en escritorio: foto, datos y relato, y la navegación abajo;
 * en la vista general la sustituye la ficha. En móvil son las tarjetas y la
 * hoja (`MobileViewer`). Solo lee del store y dispara sus acciones.
 */
export function StopPanel() {
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const progress = useTripStore((state) =>
    tripProgress(state.currentStopIndex, state.trip.stops.length),
  );
  const isOverview = useTripStore((state) => state.isOverview);

  return (
    <aside
      aria-label="Detalle de la parada"
      className={`absolute right-[var(--margin)] flex min-h-0 flex-col ${isOverview ? CHIP : `overflow-hidden ${CARD}`}`}
    >
      {/* Cuánto del viaje se lleva: una línea fina en el color del capítulo. */}
      <div
        role="progressbar"
        aria-label="Progreso del viaje"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className={`h-[3px] shrink-0 bg-white/8 ${isOverview ? 'hidden' : ''}`}
      >
        <div className="h-full" style={{ width: `${progress * 100}%`, backgroundColor: chapter.color }} />
      </div>

      {isOverview && <OverviewChip />}

      <div
        id={STOP_PANEL_CONTENT_ID}
        className={`min-h-0 flex-1 flex-col ${isOverview ? 'hidden' : 'flex'}`}
      >
        {/* La foto y las miniaturas, fijas encima del relato. */}
        <div className="shrink-0">
          <ChapterStart />
          <StopHero />
          <PhotoStrip />
        </div>
        {/* Con la parada como `key`, cada parada se lee desde arriba. La foto se
            queda fuera para que lo que tenga el foco (una miniatura, la pantalla
            completa) siga ahí. */}
        <div key={stop.id} className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="px-7 pt-[18px] pb-6">
            <StopMeta />
            <div className="mt-[18px]">
              <Markdown body={stop.body} />
            </div>
            <TripEnd />
          </div>
        </div>
      </div>

      <StopNav className={isOverview ? 'hidden' : ''} />
    </aside>
  );
}
