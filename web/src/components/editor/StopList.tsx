import { StopForm } from '@/components/editor/StopForm';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import type { StopErrors } from '@/lib/chapterErrors';

interface StopListProps {
  chapterId: string;
  errors: Record<string, StopErrors>;
}

const EMPTY: StopErrors = {};

/** Las paradas de un capítulo: filas compactas, y el formulario solo en la seleccionada. */
export function StopList({ chapterId, errors }: StopListProps) {
  const store = useEditorStoreApi();
  const chapters = useEditorStore((s) => s.draft.chapters);
  const selectedStopId = useEditorStore((s) => s.selectedStopId);

  const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
  const chapter = chapters[chapterIndex];
  if (chapter === undefined) return null;
  const firstNumber = chapters.slice(0, chapterIndex).reduce((sum, c) => sum + c.stops.length, 0) + 1;
  const { selectStop, addStop } = store.getState();

  return (
    <div className="flex flex-col gap-2">
      {chapter.stops.length === 0 ? <p className="text-sm text-body">Este capítulo aún no tiene paradas.</p> : null}
      <ol className="flex flex-col gap-2">
        {chapter.stops.map((stop, i) => {
          const number = firstNumber + i;
          const open = stop.id === selectedStopId;
          const stopErrors = errors[stop.id] ?? EMPTY;
          const invalid = Object.keys(stopErrors).length > 0;
          const days = stop.dayEnd === null || stop.dayEnd === stop.dayStart ? `Día ${stop.dayStart}` : `Días ${stop.dayStart} a ${stop.dayEnd}`;
          return (
            <li key={stop.id} className={`rounded-sm border ${invalid ? 'border-error' : open ? 'border-accent/35 bg-accent/[0.07]' : 'border-transparent'}`}>
              <button
                type="button"
                className={`flex min-h-11 w-full items-center gap-3 px-3 text-left hover:text-title ${open ? 'font-medium text-title' : 'text-ui'}`}
                aria-expanded={open}
                aria-controls={`stop-form-${stop.id}`}
                onClick={() => selectStop(open ? null : stop.id)}
              >
                <span className="w-5 text-right font-mono text-xs text-muted">{number}</span>
                <span className="grow truncate">{stop.name.trim() === '' ? 'Parada sin nombre' : stop.name}</span>
                <span className="font-mono text-[11px] text-muted">{days}</span>
                {invalid ? (
                  <span className="text-sm text-error">
                    <span aria-hidden="true">⚠</span>
                    <span className="sr-only">Tiene errores</span>
                  </span>
                ) : null}
              </button>
              {open ? (
                <StopForm
                  stopId={stop.id}
                  chapterId={chapterId}
                  number={number}
                  isFirstOfTrip={number === 1}
                  isFirstInChapter={i === 0}
                  isLastInChapter={i === chapter.stops.length - 1}
                  errors={stopErrors}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      <div>
        <Button size="sm" variant="ghost" type="button" className="text-accent!" onClick={() => addStop(chapterId)}>
          <Icon name="plus" size={14} />
          Añadir parada
        </Button>
      </div>
    </div>
  );
}
