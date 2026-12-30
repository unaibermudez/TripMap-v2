import { useState, type ReactNode } from 'react';
import { fetchSuggestedOrder } from '@/api/itinerary';
import { Button } from '@/components/Button';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { savedMeters, suggestionMessage, type SuggestedOrder } from '@/lib/suggestedOrder';

type Result = ({ kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; order: SuggestedOrder }) & {
  /** Versión del viaje sobre la que se calculó. */
  version: string;
};

/**
 * «Sugerir orden»: pide el orden más corto del viaje guardado y, si mejora,
 * ofrece aplicarlo. Se pide desde el menú y la respuesta sale en el panel.
 */
export function useSuggestOrder(tripId: string): { suggest: () => void; result: ReactNode } {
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

  return {
    suggest: () => void suggest(),
    result:
      shown === null ? null : (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-raised px-4 py-3">
          {shown.kind === 'failed' ? (
            <p role="alert" className="text-sm text-error">
              No se ha podido calcular el orden.
            </p>
          ) : (
            <p role="status" className="grow text-sm text-ui">
              {shown.kind === 'loading' ? 'Calculando…' : suggestionMessage(shown.order)}
            </p>
          )}
          {shown.kind === 'loading' ? null : (
            <div className="flex gap-2">
              {shown.kind === 'failed' || savedMeters(shown.order) === null ? null : (
                <Button type="button" onClick={() => apply(shown.order)}>
                  Aplicar
                </Button>
              )}
              <Button variant="ghost" type="button" onClick={() => setResult(null)}>
                Cerrar
              </Button>
            </div>
          )}
        </div>
      ),
  };
}
