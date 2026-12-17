import { useMemo } from 'react';
import { ChapterForm } from '@/components/editor/ChapterForm';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { SuggestOrder } from '@/components/editor/SuggestOrder';
import { buttonClass } from '@/components/SiteHeader';
import { chapterErrors } from '@/lib/chapterErrors';

export function ChapterList({ tripId }: { tripId: string }) {
  const store = useEditorStoreApi();
  const draft = useEditorStore((s) => s.draft);
  const serverErrors = useEditorStore((s) => s.serverErrors);
  const touched = useEditorStore((s) => s.touched);
  const reveal = useEditorStore((s) => s.revealErrors);
  const errors = useMemo(() => chapterErrors(draft, serverErrors, { touched, reveal }), [draft, serverErrors, touched, reveal]);
  const chapters = draft.chapters;

  return (
    <section aria-labelledby="chapters-heading" className="flex flex-col gap-3">
      <h2 id="chapters-heading" className="font-serif text-xl text-title">
        Capítulos
      </h2>
      <SuggestOrder tripId={tripId} />
      {errors.trip.map((message) => (
        <p key={message} role="alert" className="text-sm text-red-300">
          {message}
        </p>
      ))}
      {chapters.length === 0 ? <p className="text-body">Aún no hay capítulos.</p> : null}
      <ol className="flex flex-col gap-3">
        {chapters.map((chapter, index) => (
          <ChapterForm key={chapter.id} chapterId={chapter.id} index={index} count={chapters.length} errors={errors.byChapter[chapter.id] ?? {}} stopErrors={errors.byStop} />
        ))}
      </ol>
      <div>
        <button type="button" className={buttonClass} onClick={() => store.getState().addChapter()}>
          Añadir capítulo
        </button>
      </div>
    </section>
  );
}
