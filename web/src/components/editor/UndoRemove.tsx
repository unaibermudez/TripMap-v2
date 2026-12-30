import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { allStops } from '@/lib/editor';
import type { RemovedStop } from '@/lib/editorDays';

const VISIBLE_MS = 7000;

/**
 * «Vík, quitada · Deshacer», unos segundos; o el capítulo que ha desaparecido al
 * llevarse su única parada. En el móvil va debajo de la lista, sin taparla.
 */
export function UndoRemove() {
  const removed = useEditorStore((s) => s.removed);
  const moved = useEditorStore((s) => s.removed !== null && allStops(s.draft).some((stop) => stop.id === s.removed?.stop.id));
  return (
    <div role="status" className="pointer-events-none flex shrink-0 justify-center bg-basalt px-4 max-md:not-empty:border-t max-md:not-empty:border-hairline max-md:not-empty:py-2 md:fixed md:inset-x-0 md:bottom-4 md:z-20 md:bg-transparent">
      {removed === null ? null : (
        <Offer
          key={removed.stop.id}
          removed={removed}
          text={moved ? `Capítulo «${removed.chapter.title}», sin paradas` : `${removed.stop.name.trim() === '' ? 'Parada' : removed.stop.name}, quitada`}
        />
      )}
    </div>
  );
}

function Offer({ removed, text }: { removed: RemovedStop; text: string }) {
  const store = useEditorStoreApi();
  // Con el ratón o el foco encima no se va: quien llega con el teclado tarda más.
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => store.getState().forgetRemoved(), VISIBLE_MS);
    return () => clearTimeout(timer);
    // Otro cambio de la misma parada empieza la cuenta de nuevo.
  }, [held, removed, store]);

  const undo = () => {
    flushSync(() => store.getState().undoRemove());
    document.getElementById(`stop-row-${removed.stop.id}`)?.focus();
  };

  return (
    <p
      className="pointer-events-auto flex min-h-13 max-w-full items-center gap-3 rounded-full border border-line bg-basalt pr-2 pl-5 font-semibold text-title shadow-[0_18px_40px_rgb(0_0_0/0.45)]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="line-clamp-2">{text}</span>
      <button type="button" className="min-h-11 shrink-0 cursor-pointer rounded-full px-3 text-accent hover:underline" onClick={undo}>
        Deshacer
      </button>
    </p>
  );
}
