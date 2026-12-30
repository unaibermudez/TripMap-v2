import { useId, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/Button';
import { ChapterForm } from '@/components/editor/ChapterForm';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Field } from '@/components/Field';
import type { DraftErrors } from '@/lib/chapterErrors';
import { isUndivided } from '@/lib/defaultChapter';
import { stopRows } from '@/lib/editorDays';
import { chapterKey } from '@/lib/editor';
import { inputClass, textareaClass } from '@/lib/fieldClass';
import { TRIP_TOUCH_ID, visibleTripErrors } from '@/lib/tripForm';

/**
 * Lo del viaje que casi nunca se toca: la descripción, la fecha y los capítulos.
 * Lo escrito vive en el store y se guarda solo, como la ruta.
 */
export function TripOptions({ errors }: { errors: DraftErrors }) {
  const store = useEditorStoreApi();
  const values = useEditorStore((s) => s.tripValues);
  const touched = useEditorStore((s) => s.touched);
  const reveal = useEditorStore((s) => s.tripRevealErrors);
  const serverFields = useEditorStore((s) => s.tripFields);
  const fields = visibleTripErrors(values, touched, reveal, serverFields);
  const { setTripValue } = store.getState();
  const blur = (field: string) => () => store.getState().touch(TRIP_TOUCH_ID, field);

  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-hairline pb-5">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="trip-description" className="text-sm text-secondary-strong">
          Descripción
        </label>
        <textarea
          id="trip-description"
          className={`${textareaClass} field-sizing-content max-h-72 min-h-20`}
          rows={2}
          maxLength={2000}
          value={values.description}
          onChange={(e) => setTripValue('description', e.target.value)}
          onBlur={blur('description')}
          aria-invalid={fields['description'] === undefined ? undefined : true}
          aria-describedby={fields['description'] === undefined ? undefined : 'trip-description-error'}
        />
        <p id="trip-description-error" aria-live="polite" className="text-sm text-error">
          {fields['description']}
        </p>
      </div>
      <Field label="Fecha de inicio (opcional)" type="date" value={values.startDate} onChange={(e) => setTripValue('startDate', e.target.value)} onBlur={blur('startDate')} error={fields['startDate']} />
      <ChapterOptions errors={errors} />
    </div>
  );
}

/** Partir el viaje en capítulos. Con uno solo no se nombra, salvo que ya tuviera título propio. */
function ChapterOptions({ errors }: { errors: DraftErrors }) {
  const store = useEditorStoreApi();
  const id = useId();
  const draft = useEditorStore((s) => s.draft);
  const [chosen, setChosen] = useState('');
  const candidates = useMemo(() => stopRows(draft).filter((row) => !row.isFirstInChapter), [draft]);
  const selected = candidates.find((row) => row.stop.id === chosen) ?? candidates[0];
  const only = draft.chapters.length === 1 ? draft.chapters[0] : undefined;
  const onlyErrors = only === undefined ? undefined : errors.byChapter[only.id];
  const showOnly = only !== undefined && (!isUndivided(draft.chapters) || onlyErrors !== undefined);

  const split = (stopId: string) => {
    const before = new Set(draft.chapters.map((chapter) => chapter.id));
    flushSync(() => store.getState().splitChapter(stopId));
    // El nuevo trae el nombre por defecto, seleccionado para escribir el suyo encima.
    const created = store.getState().draft.chapters.find((chapter) => !before.has(chapter.id));
    const form = document.getElementById(`chapter-${created?.id ?? ''}`);
    form?.scrollIntoView({ block: 'center' });
    const title = form?.querySelector('input');
    title?.focus({ preventScroll: true });
    title?.select();
  };

  return (
    <>
      {showOnly ? <ChapterForm key={chapterKey(only)} chapterId={only.id} index={0} count={1} errors={onlyErrors ?? {}} /> : null}
      {selected === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="text-sm text-secondary-strong">
            {draft.chapters.length === 1 ? 'Agrupar en capítulos: empieza uno en' : 'Empezar otro capítulo en'}
          </label>
          <div className="flex gap-2">
            <select id={id} className={inputClass} value={selected.stop.id} onChange={(e) => setChosen(e.target.value)}>
              {candidates.map(({ stop, number }) => (
                <option key={stop.id} value={stop.id}>
                  {number}. {stop.name.trim() === '' ? 'Parada sin nombre' : stop.name}
                </option>
              ))}
            </select>
            <Button type="button" className="h-11!" onClick={() => split(selected.stop.id)}>
              Crear capítulo
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
