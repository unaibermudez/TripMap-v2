import { useState } from 'react';
import { Field } from '@/components/Field';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { StopList } from '@/components/editor/StopList';
import { chapterSummary } from '@/lib/editorOutline';
import type { ChapterErrors, StopErrors } from '@/lib/chapterErrors';

interface ChapterFormProps {
  chapterId: string;
  /** Si el cuerpo se ve; lo decide `ChapterList`, que guarda qué capítulos se han plegado. */
  expanded: boolean;
  onToggle: () => void;
  index: number;
  count: number;
  errors: ChapterErrors;
  stopErrors: Record<string, StopErrors>;
}

export function ChapterForm({ chapterId, expanded, onToggle, index, count, errors, stopErrors }: ChapterFormProps) {
  const store = useEditorStoreApi();
  const chapter = useEditorStore((s) => s.draft.chapters.find((c) => c.id === chapterId));
  const [confirming, setConfirming] = useState(false);
  const active = useEditorStore((s) => s.selectedStopId !== null && (s.draft.chapters.find((c) => c.id === chapterId)?.stops.some((stop) => stop.id === s.selectedStopId) ?? false));
  if (chapter === undefined) return null;

  const { updateChapter, moveChapter, removeChapter, touch } = store.getState();
  const number = index + 1;

  const bodyId = `chapter-body-${chapterId}`;
  const title = chapter.title.trim() === '' ? `Capítulo ${number}` : chapter.title;
  const invalid = Object.values(errors).some((e) => e !== undefined) || chapter.stops.some((stop) => Object.values(stopErrors[stop.id] ?? {}).some((e) => e !== undefined));

  return (
    <li id={`chapter-${chapterId}`} className={`flex flex-col rounded-lg border ${active ? 'border-accent/35' : 'border-hairline'} bg-plate`} aria-label={`Capítulo ${number}`}>
      <button
        type="button"
        className="flex h-[52px] w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-raised"
        aria-expanded={expanded}
        aria-controls={bodyId}
        aria-current={active ? 'true' : undefined}
        onClick={onToggle}
      >
        <span aria-hidden="true" className="h-6 w-1 shrink-0 rounded-sm" style={{ backgroundColor: chapter.color }} />
        <span className="min-w-0 grow">
          <span className="block truncate font-serif text-lg leading-tight text-title">{title}</span>
          <span className="block font-mono text-[11px] text-muted">{chapterSummary(chapter)}</span>
        </span>
        {invalid ? (
          <span className="text-sm text-error">
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">Tiene errores</span>
          </span>
        ) : null}
        <span aria-hidden="true" className={`text-muted ${expanded ? 'rotate-90' : ''}`}>
          <Icon name="chevron" size={16} />
        </span>
      </button>
      {expanded ? (
        <div id={bodyId} className="flex flex-col gap-3 border-t border-hairline p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="ghost" type="button" disabled={index === 0} onClick={() => moveChapter(chapterId, 'up')} aria-label={`Subir el capítulo ${number}`}>
              Subir
            </Button>
            <Button size="sm" variant="ghost" type="button" disabled={index === count - 1} onClick={() => moveChapter(chapterId, 'down')} aria-label={`Bajar el capítulo ${number}`}>
              Bajar
            </Button>
            {confirming ? null : (
              <Button size="sm" variant="danger" type="button" aria-label={`Borrar el capítulo ${number}`} onClick={() => (chapter.stops.length > 0 ? setConfirming(true) : removeChapter(chapterId))}>
                Borrar
              </Button>
            )}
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
        </div>
      ) : null}
    </li>
  );
}
