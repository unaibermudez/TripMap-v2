import { useMemo } from 'react';
import { ChapterForm } from '@/components/editor/ChapterForm';
import { Disclosure } from '@/components/editor/Disclosure';
import { StopForm } from '@/components/editor/StopForm';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import type { ChapterErrors, DraftErrors, StopErrors } from '@/lib/chapterErrors';
import { readableTextOn } from '@/lib/color';
import { formatDistance } from '@/lib/distances';
import { dayDate, stopRows, type StopRow } from '@/lib/editorDays';
import { chapterKey } from '@/lib/editor';
import { currentLegs } from '@/lib/editorStore';
import { thumbSrc } from '@/lib/photos';
import { withBase } from '@/lib/assets';

const NO_STOP_ERRORS: StopErrors = {};
const NO_CHAPTER_ERRORS: ChapterErrors = {};

function hasErrors(errors: StopErrors | ChapterErrors): boolean {
  return Object.values(errors).some((message) => message !== undefined);
}

/**
 * Las paradas en su orden, por días. Es una sola lista, con el título del día (y
 * el del capítulo, si hay más de uno) dentro de la primera parada de cada grupo:
 * así una parada que cambia de grupo es la misma fila y no pierde lo que se
 * estaba haciendo en ella.
 */
export function StopList({ errors }: { errors: DraftErrors }) {
  const draft = useEditorStore((s) => s.draft);
  const legs = useEditorStore((s) => s.legs);
  const selectedStopId = useEditorStore((s) => s.selectedStopId);
  const startDate = useEditorStore((s) => s.tripValues.startDate);
  const rows = useMemo(() => stopRows(draft), [draft]);
  const distances = useMemo(() => currentLegs({ draft, legs }), [draft, legs]);
  const chapterCount = draft.chapters.length;

  return (
    <ol aria-label="Paradas" className="flex flex-col">
      {rows.map((row) => (
        <li key={row.stop.id} className="scroll-mt-2">
          {chapterCount > 1 && row.isFirstInChapter ? <ChapterHeading row={row} count={chapterCount} errors={errors.byChapter[row.chapter.id] ?? NO_CHAPTER_ERRORS} /> : null}
          {row.startsDay ? (
            <h3 className="mt-6 flex items-baseline gap-2 border-b border-hairline pb-1.5 font-semibold text-title">
              Día {row.stop.dayStart}
              <span className="text-sm font-normal text-secondary">{dayDate(startDate, row.stop.dayStart)}</span>
            </h3>
          ) : null}
          <StopItem
            row={row}
            divided={!row.startsDay}
            open={row.stop.id === selectedStopId}
            meters={distances[row.stop.id]?.distanceM}
            errors={errors.byStop[row.stop.id] ?? NO_STOP_ERRORS}
          />
        </li>
      ))}
    </ol>
  );
}

function ChapterHeading({ row: { chapter, chapterIndex }, count, errors }: { row: StopRow; count: number; errors: ChapterErrors }) {
  const title = chapter.title.trim() === '' ? `Capítulo ${chapterIndex + 1}` : chapter.title;
  return (
    <section aria-label={`Capítulo ${chapterIndex + 1}: ${title}`} className="mt-8 border-l-4 pl-3" style={{ borderColor: chapter.color }}>
      {/* La `key` la abre al partir un capítulo: el nuevo está sin nombre. */}
      <Disclosure key={chapterKey(chapter)} label={title} initiallyOpen={chapter.isNew && chapterIndex > 0} hasError={hasErrors(errors)} className="font-serif text-xl leading-tight text-title">
        <ChapterForm chapterId={chapter.id} index={chapterIndex} count={count} errors={errors} />
      </Disclosure>
    </section>
  );
}

interface StopItemProps {
  row: StopRow;
  /** Lleva una línea encima, que la separa de la anterior del mismo día. */
  divided: boolean;
  open: boolean;
  meters: number | undefined;
  errors: StopErrors;
}

function StopItem({ row, divided, open, meters, errors }: StopItemProps) {
  const store = useEditorStoreApi();
  const { stop, number, chapter } = row;
  const photo = stop.photos[0];
  return (
    <div className={divided ? 'border-t border-hairline' : ''}>
      <button
        type="button"
        id={`stop-row-${stop.id}`}
        className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-sm py-2 text-left hover:text-white focus-visible:ring-[3px] focus-visible:ring-accent focus-visible:outline-none focus-visible:ring-inset"
        aria-expanded={open}
        aria-controls={`stop-form-${stop.id}`}
        onClick={() => store.getState().selectStop(open ? null : stop.id)}
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold" style={{ backgroundColor: chapter.color, color: readableTextOn(chapter.color) }}>
          {number}
        </span>
        <span className="min-w-0 grow">
          <span className="block truncate font-semibold text-title">{stop.name.trim() === '' ? 'Parada sin nombre' : stop.name}</span>
          {stop.dayEnd !== null && stop.dayEnd > stop.dayStart ? <span className="block text-sm text-secondary">Hasta el día {stop.dayEnd}</span> : null}
        </span>
        {hasErrors(errors) ? (
          <span className="text-sm text-error">
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">Tiene errores</span>
          </span>
        ) : null}
        {meters === undefined ? null : <span className="shrink-0 text-sm text-secondary">{formatDistance(meters)}</span>}
        {photo === undefined ? null : <img src={withBase(thumbSrc(photo.src))} alt="" width={44} height={44} loading="lazy" className="size-11 shrink-0 rounded-sm bg-plate object-cover" />}
      </button>
      {open ? <StopForm row={row} errors={errors} /> : null}
    </div>
  );
}
