import { useState } from 'react';
import { Field } from '@/components/Field';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { StopList } from '@/components/editor/StopList';
import type { ChapterErrors, StopErrors } from '@/lib/chapterErrors';

interface ChapterFormProps {
  chapterId: string;
  index: number;
  count: number;
  errors: ChapterErrors;
  stopErrors: Record<string, StopErrors>;
}

export function ChapterForm({ chapterId, index, count, errors, stopErrors }: ChapterFormProps) {
  const store = useEditorStoreApi();
  const chapter = useEditorStore((s) => s.draft.chapters.find((c) => c.id === chapterId));
  const [confirming, setConfirming] = useState(false);
  if (chapter === undefined) return null;

  const { updateChapter, moveChapter, removeChapter, touch } = store.getState();
  const number = index + 1;

  return (
    <li id={`chapter-${chapterId}`} className="plate flex flex-col gap-3 p-4" aria-label={`Capítulo ${number}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-serif text-lg text-title">
          <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: chapter.color }} />
          Capítulo {number}
        </h3>
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" type="button" disabled={index === 0} onClick={() => moveChapter(chapterId, 'up')} aria-label={`Subir el capítulo ${number}`}>
            Subir
          </Button>
          <Button size="sm" variant="ghost" type="button" disabled={index === count - 1} onClick={() => moveChapter(chapterId, 'down')} aria-label={`Bajar el capítulo ${number}`}>
            Bajar
          </Button>
          {confirming ? null : (
            <Button size="sm" variant="danger"
              type="button"
              aria-label={`Borrar el capítulo ${number}`}
              onClick={() => (chapter.stops.length > 0 ? setConfirming(true) : removeChapter(chapterId))}
            >
              Borrar
            </Button>
          )}
        </div>
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label={`Confirmar el borrado del capítulo ${number}`}>
          <span className="text-sm text-body">
            ¿Borrar este capítulo y sus {chapter.stops.length} {chapter.stops.length === 1 ? 'parada' : 'paradas'}?
          </span>
          <Button size="sm" variant="danger" type="button" onClick={() => removeChapter(chapterId)}>
            Sí, borrar
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setConfirming(false)}>
            No
          </Button>
        </div>
      ) : null}
      <Field label="Título del capítulo" required value={chapter.title} onChange={(e) => updateChapter(chapterId, { title: e.target.value })} onBlur={() => touch(chapterId, 'title')} error={errors.title} />
      <Field
        label="Subtítulo (opcional)"
        value={chapter.subtitle ?? ''}
        onChange={(e) => updateChapter(chapterId, { subtitle: e.target.value === '' ? null : e.target.value })}
        error={errors.subtitle}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`chapter-color-${chapterId}`} className="text-sm text-secondary-strong">
          Color
        </label>
        <input
          id={`chapter-color-${chapterId}`}
          type="color"
          className="h-10 w-16 cursor-pointer rounded-sm border border-hairline bg-plate"
          value={chapter.color}
          onChange={(e) => updateChapter(chapterId, { color: e.target.value })}
          aria-invalid={errors.color === undefined ? undefined : true}
        />
        {errors.color === undefined ? null : <p className="text-sm text-error">{errors.color}</p>}
      </div>
      <div data-testid="chapter-stops-slot">
        {errors.stops === undefined ? null : <p className="text-sm text-error">{errors.stops}</p>}
        <StopList chapterId={chapterId} errors={stopErrors} />
      </div>
      {errors.general === undefined ? null : (
        <p role="alert" className="text-sm text-error">
          {errors.general}
        </p>
      )}
    </li>
  );
}
