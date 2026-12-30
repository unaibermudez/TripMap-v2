import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';

const VISIBLE_MS = 7000;

/** «Vík, quitada · Deshacer», unos segundos. */
export function UndoRemove() {
  const removed = useEditorStore((s) => s.removed);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-4">
      {removed === null ? null : <Offer key={removed.stop.id} stopId={removed.stop.id} name={removed.stop.name.trim() === '' ? 'Parada' : removed.stop.name} />}
    </div>
  );
}

function Offer({ stopId, name }: { stopId: string; name: string }) {
  const store = useEditorStoreApi();
  // Con el ratón o el foco encima no se va: quien llega con el teclado tarda más.
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => store.getState().forgetRemoved(), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [held, store]);

  const undo = () => {
    flushSync(() => store.getState().undoRemove());
    document.getElementById(`stop-row-${stopId}`)?.focus();
  };

  return (
    <p
      className="pointer-events-auto flex min-h-13 max-w-full items-center gap-3 rounded-full border border-line bg-basalt pr-2 pl-5 font-semibold text-title shadow-[0_18px_40px_rgb(0_0_0/0.45)]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="truncate">{name}, quitada</span>
      <button type="button" className="min-h-11 shrink-0 cursor-pointer rounded-full px-3 text-accent hover:underline" onClick={undo}>
        Deshacer
      </button>
    </p>
  );
}
