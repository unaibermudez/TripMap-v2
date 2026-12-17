import { useState } from 'react';
import { fetchSuggestedOrder } from '@/api/itinerary';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { buttonClass } from '@/components/SiteHeader';
import { savedMeters, suggestionMessage, type SuggestedOrder } from '@/lib/suggestedOrder';

type Result = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; order: SuggestedOrder };

/** «Sugerir orden»: pide el orden más corto del viaje guardado y, si mejora, lo aplica al borrador. */
export function SuggestOrder({ tripId }: { tripId: string }) {
  const store = useEditorStoreApi();
  const dirty = useEditorStore((s) => s.dirty);
  const [result, setResult] = useState<Result | null>(null);

  const suggest = async () => {
    setResult({ kind: 'loading' });
    const order = await fetchSuggestedOrder(tripId);
    setResult(order === null ? { kind: 'failed' } : { kind: 'done', order });
  };

  const apply = (order: SuggestedOrder) => {
    store.getState().applySuggestedOrder(order);
    setResult(null);
  };

  // Con cambios sin guardar el servidor calcularía sobre lo guardado: no se enseña.
  const shown = dirty ? null : result;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonClass} disabled={dirty || result?.kind === 'loading'} onClick={() => void suggest()}>
        Sugerir orden
      </button>
      {dirty ? <p className="text-sm text-body">Guarda los cambios para sugerir un orden.</p> : null}
      {shown?.kind === 'failed' ? (
        <p role="alert" className="text-sm text-red-300">
          No se ha podido calcular el orden.
        </p>
      ) : null}
      {shown?.kind === 'done' ? (
        <>
          <p role="status" className="text-sm text-body">
            {suggestionMessage(shown.order)}
          </p>
          {savedMeters(shown.order) === null ? null : (
            <button type="button" className={buttonClass} onClick={() => apply(shown.order)}>
              Aplicar
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}
