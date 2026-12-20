import { useRef, type KeyboardEvent } from 'react';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { editorTabs, tabKeyTarget } from '@/lib/tabKeys';

/** Pestañas Lista y Mapa del editor en móvil; el tabpanel de cada una lo pinta la página. */
export function MobileTabs() {
  const store = useEditorStoreApi();
  const current = useEditorStore((s) => s.mobileTab);
  const tabs = editorTabs(useEditorStore((s) => s.proposals.open));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const target = tabKeyTarget(event.key, index, tabs.length);
    const next = target === null ? undefined : tabs[target];
    if (target === null || next === undefined) return;
    event.preventDefault();
    store.getState().setMobileTab(next.id);
    refs.current[target]?.focus();
  };

  return (
    <div className="border-b border-hairline px-4 py-2.5">
      <div role="tablist" aria-label="Vista del editor" className="flex overflow-hidden rounded-sm border border-line">
        {tabs.map((tab, index) => {
          const selected = tab.id === current;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                refs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`editor-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`editor-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className={`h-11 flex-1 text-[13px] font-medium ${selected ? 'bg-title text-basalt' : 'text-body hover:text-title'}`}
              onClick={() => store.getState().setMobileTab(tab.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
