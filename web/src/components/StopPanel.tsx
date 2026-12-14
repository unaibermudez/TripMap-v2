import { ChapterStart } from '@/components/ChapterStart';
import { KeysHint } from '@/components/KeysHint';
import { Markdown } from '@/components/Markdown';
import { OverviewChip } from '@/components/OverviewChip';
import { PhotoStrip } from '@/components/PhotoStrip';
import { SheetPeek } from '@/components/SheetPeek';
import { StopHero } from '@/components/StopHero';
import { StopMeta } from '@/components/StopMeta';
import { StopNav } from '@/components/StopNav';
import { TripEnd } from '@/components/TripEnd';
import { tripProgress } from '@/lib/panelText';
import { selectCurrentChapter, selectCurrentStop } from '@/lib/store';
import { useTripStore } from '@/components/TripStoreProvider';

/** El `aria-controls` del asa que despliega la hoja en móvil. */
export const STOP_PANEL_CONTENT_ID = 'stop-panel-content';

/** Escritorio: la tarjeta flotante, de arriba abajo a la derecha. */
const CARD =
  'md:top-[var(--margin)] md:bottom-[var(--margin)] md:w-[var(--card-w)] md:rounded-[4px] md:border md:border-hairline md:bg-[rgba(16,23,27,0.96)]';
/**
 * Escritorio, vista general: solo la ficha, que pone su propia placa. Va bajo la
 * barra cuando la barra está en la fila del título (`wide`); por debajo la barra
 * baja a la izquierda y la ficha sube al margen.
 */
const CHIP = 'md:top-[var(--margin)] md:w-[var(--chip-w)] md:overflow-visible wide:top-[var(--chip-top)]';

/**
 * La parada activa, con el mismo marcado en escritorio y en móvil (§3.6). En
 * escritorio es la tarjeta flotante: foto, datos y relato, y la navegación
 * abajo; en la vista general la sustituye la ficha. En móvil va dentro de la
 * hoja: recogida enseña la cabecera (o la ficha, en la vista general) y la
 * navegación; desplegada, el relato entero, que despliega el asa de la hoja.
 * Solo lee del store y dispara sus acciones.
 */
export function StopPanel() {
  const stop = useTripStore(selectCurrentStop);
  const chapter = useTripStore(selectCurrentChapter);
  const progress = useTripStore((state) =>
    tripProgress(state.currentStopIndex, state.trip.stops.length),
  );
  const isPanelOpen = useTripStore((state) => state.isPanelOpen);
  const isOverview = useTripStore((state) => state.isOverview);

  return (
    <aside
      aria-label="Detalle de la parada"
      className={`flex min-h-0 flex-1 flex-col overflow-hidden md:absolute md:right-[var(--margin)] ${
        isOverview ? CHIP : CARD
      }`}
    >
      {/* Cuánto del viaje se lleva: una línea fina en el color del capítulo. */}
      <div
        role="progressbar"
        aria-label="Progreso del viaje"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className={`h-[3px] shrink-0 bg-white/8 ${isOverview ? 'md:hidden' : ''}`}
      >
        <div className="h-full" style={{ width: `${progress * 100}%`, backgroundColor: chapter.color }} />
      </div>

      {/* Móvil con la hoja recogida, y escritorio en la vista general. Mientras
          se arrastra la hoja deja sitio al relato (`data-expanding`). */}
      <div
        className={`min-h-0 flex-1 overflow-hidden group-data-[expanding]/sheet:hidden md:flex-none ${
          isPanelOpen ? 'hidden' : ''
        } ${isOverview ? 'md:block' : 'md:hidden'}`}
      >
        {isOverview ? <OverviewChip /> : <SheetPeek />}
      </div>

      <div
        id={STOP_PANEL_CONTENT_ID}
        className={`min-h-0 flex-1 flex-col ${
          isPanelOpen ? 'flex' : 'hidden group-data-[expanding]/sheet:flex'
        } ${isOverview ? 'md:hidden' : 'md:flex'}`}
      >
        {/* Escritorio: la foto y las miniaturas, fijas encima del relato. */}
        <div className="hidden shrink-0 md:block">
          <ChapterStart />
          <StopHero />
          <PhotoStrip />
        </div>
        {/* Lo que se desplaza: en móvil la foto y el relato, en escritorio solo
            el relato. Con la parada como `key`, cada parada se lee desde
            arriba. La foto de escritorio se queda fuera para que lo que tenga
            el foco (una miniatura, la pantalla completa) siga ahí. */}
        <div key={stop.id} className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="md:hidden">
            <ChapterStart />
            <StopHero />
          </div>
          <div className="px-4 pt-4 pb-5 md:px-7 md:pt-[18px] md:pb-6">
            <StopMeta />
            <div className="mt-3.5 md:mt-[18px]">
              <Markdown body={stop.body} />
            </div>
            <TripEnd />
          </div>
        </div>
      </div>

      {!isOverview && <KeysHint />}
      <StopNav className={isOverview ? 'md:hidden' : ''} />
    </aside>
  );
}
