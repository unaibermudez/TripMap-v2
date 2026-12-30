import { useState, type ReactNode } from 'react';
import { fetchSuggestedOrder } from '@/api/itinerary';
import { Button } from '@/components/Button';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { savedMeters, suggestionMessage, type SuggestedOrder } from '@/lib/suggestedOrder';

type Result =
  | { kind: 'loading' }
  /** `version`, la del viaje sobre la que se calculó. */
  | { kind: 'failed'; version: string }
  | { kind: 'done'; order: SuggestedOrder; version: string };

/**
 * «Sugerir orden»: pide el orden más corto del viaje guardado y, si mejora,
 * ofrece aplicarlo. Se pide desde el menú y la respuesta sale en el panel.
 */
export function useSuggestOrder(tripId: string): { suggest: () => void; result: ReactNode } {
  const store = useEditorStoreApi();
  const pending = useEditorStore((s) => s.pending);
  const version = useEditorStore((s) => s.version);
  const [result, setResult] = useState<Result | null>(null);

  const suggest = async () => {
    setResult({ kind: 'loading' });
    // El servidor lo calcula sobre lo guardado.
    await store.getState().flush();
    const { pending, version: asked } = store.getState();
    const order = pending ? null : await fetchSuggestedOrder(tripId);
    setResult(order === null ? { kind: 'failed', version: asked } : { kind: 'done', order, version: asked });
  };

  const apply = (order: SuggestedOrder) => {
    store.getState().applySuggestedOrder(order);
    setResult(null);
  };

  // Una sugerencia vale para la versión sobre la que se calculó y mientras no se cambie nada.
  const stale = result !== null && result.kind !== 'loading' && (pending || result.version !== version);
  const shown = stale ? null : result;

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
