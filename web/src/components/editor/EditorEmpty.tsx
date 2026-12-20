import { useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { ProposalsToggle } from '@/components/editor/ProposalsPanel';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';

const STEPS = [
  { title: 'Ponle nombre y fechas', text: 'Ya tiene nombre. Las fechas son opcionales.' },
  { title: 'Añade un capítulo', text: 'Agrupa las paradas por etapas: un día, una región, un tramo.' },
  { title: 'Busca la primera parada', text: 'Escribe un lugar y fíjalo en el mapa.' },
];

/** Un viaje sin capítulos: los tres pasos y un único primario, «Añadir capítulo». */
export function EditorEmpty({ tripId, title }: { tripId: string; title: string }) {
  const store = useEditorStoreApi();
  return (
    <section aria-labelledby="editor-empty-heading" className="flex flex-col gap-4">
      <h2 id="editor-empty-heading" className="font-serif text-2xl text-title">
        Empieza {title.trim() === '' ? 'tu viaje' : `«${title}»`}
      </h2>
      <p className="text-body">Un viaje se arma en tres pasos. Puedes volver aquí cuando quieras: se guarda como borrador.</p>
      <ol className="flex flex-col gap-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-line font-mono text-xs text-secondary">
              {index === 0 ? <Icon name="check" size={14} /> : index + 1}
            </span>
            <div>
              <p className="font-medium text-title">{step.title}</p>
              <p className="text-sm text-body">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="lg" type="button" onClick={() => store.getState().addChapter()}>
          <Icon name="plus" />
          Añadir capítulo
        </Button>
        <ProposalsToggle tripId={tripId} />
      </div>
    </section>
  );
}
