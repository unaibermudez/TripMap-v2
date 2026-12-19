import { useState } from 'react';
import { TripForm } from '@/components/editor/TripForm';
import { useEditorStore } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { kindLabel, visibilityLabel, visibilityTone } from '@/lib/tripList';
import type { TripDetails } from '@/lib/tripPatch';

interface TripSummaryProps {
  /** El viaje tal como se cargó: el formulario parte de él. */
  trip: TripDetails;
  /** Lo último que se sabe del viaje en el servidor. */
  current: TripDetails;
  onSaved: (trip: TripDetails) => void;
}

/** Cabecera del panel: el viaje en resumen y, plegado, el formulario de sus datos. */
export function TripSummary({ trip, current, onSaved }: TripSummaryProps) {
  const [open, setOpen] = useState(false);
  const chapters = useEditorStore((s) => s.draft.chapters);
  const stops = chapters.reduce((sum, chapter) => sum + chapter.stops.length, 0);
  return (
    <section aria-label="Resumen del viaje" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-serif text-2xl leading-tight text-title">{current.title}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip>{kindLabel(current.kind)}</Chip>
            <Chip tone={visibilityTone(current.visibility)}>{visibilityLabel(current.visibility)}</Chip>
          </div>
          <p className="mt-2 font-mono text-xs text-muted">
            {chapters.length === 1 ? '1 capítulo' : `${chapters.length} capítulos`} · {stops === 1 ? '1 parada' : `${stops} paradas`}
          </p>
        </div>
        <Button size="sm" variant="secondary" aria-expanded={open} aria-controls="trip-details" onClick={() => setOpen((value) => !value)}>
          Datos del viaje
        </Button>
      </div>
      {/* Oculto, no desmontado: lo escrito sin guardar se conserva al plegarlo. */}
      <div id="trip-details" hidden={!open}>
        <TripForm trip={trip} onSaved={onSaved} />
      </div>
    </section>
  );
}
