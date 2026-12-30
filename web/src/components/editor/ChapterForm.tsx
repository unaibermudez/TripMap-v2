import { Button } from '@/components/Button';
import { keepFocus } from '@/components/editor/focus';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Field } from '@/components/Field';
import type { ChapterErrors } from '@/lib/chapterErrors';

interface ChapterFormProps {
  chapterId: string;
  index: number;
  count: number;
  errors: ChapterErrors;
}

/** Los datos de un capítulo; moverlo y quitarlo, solo si hay más de uno. */
export function ChapterForm({ chapterId, index, count, errors }: ChapterFormProps) {
  const store = useEditorStoreApi();
  const chapter = useEditorStore((s) => s.draft.chapters.find((c) => c.id === chapterId));
  if (chapter === undefined) return null;
  const { updateChapter, moveChapter, joinChapter, touch } = store.getState();
  const number = index + 1;

  return (
    <div id={`chapter-${chapterId}`} role="group" tabIndex={-1} aria-label={`Capítulo ${number}`} className="flex flex-col gap-3 pb-3 outline-none">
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
          className="h-11 w-16 cursor-pointer rounded-sm border border-hairline bg-plate"
          value={chapter.color}
          onChange={(e) => updateChapter(chapterId, { color: e.target.value })}
          aria-invalid={errors.color === undefined ? undefined : true}
        />
        {errors.color === undefined ? null : <p className="text-sm text-error">{errors.color}</p>}
      </div>
      {errors.stops === undefined ? null : <p className="text-sm text-error">{errors.stops}</p>}
      {errors.general === undefined ? null : (
        <p role="alert" className="text-sm text-error">
          {errors.general}
        </p>
      )}
      {count < 2 ? null : (
        <div className="-ml-4 flex flex-wrap items-center">
          <Button variant="ghost" type="button" disabled={index === 0} onClick={(e) => keepFocus(e.currentTarget, () => moveChapter(chapterId, 'up'))} aria-label={`Subir el capítulo ${number}`}>
            Subir
          </Button>
          <Button variant="ghost" type="button" disabled={index === count - 1} onClick={(e) => keepFocus(e.currentTarget, () => moveChapter(chapterId, 'down'))} aria-label={`Bajar el capítulo ${number}`}>
            Bajar
          </Button>
          {/* No borra nada: sus paradas pasan al capítulo de al lado. */}
          <Button variant="ghost" type="button" onClick={() => joinChapter(chapterId)} aria-label={`Juntar el capítulo ${number} con el ${index === 0 ? 'siguiente' : 'anterior'}`}>
            {index === 0 ? 'Juntar con el siguiente' : 'Juntar con el anterior'}
          </Button>
        </div>
      )}
    </div>
  );
}
