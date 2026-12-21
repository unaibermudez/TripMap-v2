import { useState } from 'react';
import { TripForm, useTripErrorsShown } from '@/components/editor/TripForm';
import { useEditorStore } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { kindLabel, visibilityLabel, visibilityTone } from '@/lib/tripList';

/** Cabecera del panel: el viaje en resumen y, plegado, el formulario de sus datos. */
export function TripSummary() {
  const [open, setOpen] = useState(false);
  const current = useEditorStore((s) => s.tripBase);
  const errorsShown = useTripErrorsShown();
  const chapters = useEditorStore((s) => s.draft.chapters);
  if (current === null) return null;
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
        <Button size="sm" variant="secondary" aria-expanded={open || errorsShown} aria-controls="trip-details" onClick={() => setOpen((value) => !value)}>
          Datos del viaje
        </Button>
      </div>
      {/* Oculto, no desmontado: lo escrito sin guardar se conserva al plegarlo. */}
      <div id="trip-details" hidden={!open && !errorsShown}>
        <TripForm />
      </div>
    </section>
  );
}
