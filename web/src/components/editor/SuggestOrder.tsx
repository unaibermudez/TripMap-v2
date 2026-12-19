import { useState } from 'react';
import { fetchSuggestedOrder } from '@/api/itinerary';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { savedMeters, suggestionMessage, type SuggestedOrder } from '@/lib/suggestedOrder';

type Result = ({ kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; order: SuggestedOrder }) & {
  /** Versión del viaje sobre la que se calculó. */
  version: string;
};

/** «Sugerir orden»: pide el orden más corto del viaje guardado y, si mejora, lo aplica al borrador. */
export function SuggestOrder({ tripId }: { tripId: string }) {
  const store = useEditorStoreApi();
  const dirty = useEditorStore((s) => s.dirty);
  const version = useEditorStore((s) => s.version);
  const [result, setResult] = useState<Result | null>(null);

  const suggest = async () => {
    setResult({ kind: 'loading', version });
    const order = await fetchSuggestedOrder(tripId);
    setResult(order === null ? { kind: 'failed', version } : { kind: 'done', order, version });
  };

  const apply = (order: SuggestedOrder) => {
    store.getState().applySuggestedOrder(order);
    setResult(null);
  };

  // Una sugerencia vale para la versión sobre la que se calculó y sin cambios sin guardar.
  const shown = dirty || result?.version !== version ? null : result;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant="ghost" type="button" disabled={dirty || shown?.kind === 'loading'} onClick={() => void suggest()}>
        Sugerir orden
      </Button>
      {dirty ? <p className="text-sm text-body">Guarda los cambios para sugerir un orden.</p> : null}
      {shown?.kind === 'loading' ? (
        <p role="status" className="text-sm text-body">
          Calculando…
        </p>
      ) : null}
      {shown?.kind === 'failed' ? (
        <p role="alert" className="text-sm text-error">
          No se ha podido calcular el orden.
        </p>
      ) : null}
      {shown?.kind === 'done' ? (
        <>
          <p role="status" className="text-sm text-body">
            {suggestionMessage(shown.order)}
          </p>
          {savedMeters(shown.order) === null ? null : (
            <Button type="button" onClick={() => apply(shown.order)}>
              Aplicar
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
