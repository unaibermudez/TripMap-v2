import { useMemo, useState } from 'react';
import { ChapterForm } from '@/components/editor/ChapterForm';
import { EditorEmpty } from '@/components/editor/EditorEmpty';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { ProposalsToggle } from '@/components/editor/ProposalsPanel';
import { SuggestOrder } from '@/components/editor/SuggestOrder';
import { Button } from '@/components/Button';
import { chapterErrors } from '@/lib/chapterErrors';
import { chapterExpanded, isEmptyDraft, toggleChapter, type Collapsed } from '@/lib/editorOutline';

export function ChapterList({ tripId, title }: { tripId: string; title: string }) {
  const store = useEditorStoreApi();
  const draft = useEditorStore((s) => s.draft);
  const serverErrors = useEditorStore((s) => s.serverErrors);
  const touched = useEditorStore((s) => s.touched);
  const reveal = useEditorStore((s) => s.revealErrors);
  const selectedStopId = useEditorStore((s) => s.selectedStopId);
  // Qué capítulos ha plegado el usuario: es solo de la vista, no del documento.
  const [collapsed, setCollapsed] = useState<Collapsed>({});
  const errors = useMemo(() => chapterErrors(draft, serverErrors, { touched, reveal }), [draft, serverErrors, touched, reveal]);
  const chapters = draft.chapters;

  if (isEmptyDraft(chapters)) return <EditorEmpty tripId={tripId} title={title} />;

  return (
    <section aria-labelledby="chapters-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="chapters-heading" className="font-mono text-[11px] font-medium tracking-wider text-secondary uppercase">
          Capítulos
        </h2>
        <div className="flex flex-wrap gap-2">
          <ProposalsToggle tripId={tripId} />
          <Button size="sm" variant="secondary" type="button" onClick={() => store.getState().addChapter()}>
            Añadir capítulo
          </Button>
        </div>
      </div>
      <SuggestOrder tripId={tripId} />
      {errors.trip.map((message) => (
        <p key={message} role="alert" className="text-sm text-error">
          {message}
        </p>
      ))}
      <ol className="flex flex-col gap-2">
        {chapters.map((chapter, index) => {
          const expanded = chapterExpanded(collapsed, chapter.id, chapter.stops.some((stop) => stop.id === selectedStopId));
          return (
            <ChapterForm
              key={chapter.id}
              chapterId={chapter.id}
              expanded={expanded}
              onToggle={() => setCollapsed((current) => toggleChapter(current, chapter.id, expanded))}
              index={index}
              count={chapters.length}
              errors={errors.byChapter[chapter.id] ?? {}}
              stopErrors={errors.byStop}
            />
          );
        })}
      </ol>
    </section>
  );
}
