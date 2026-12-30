import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation } from 'react-router';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { isWideScreen } from '@/components/editor/focus';
import { PlaceCombobox } from '@/components/editor/PlaceSearch';
import { lastDay } from '@/lib/editorDays';
import { nextStopDay } from '@/lib/editorStore';
import { wantsSearchFocus } from '@/lib/newTrip';

const LINK = 'min-h-11 cursor-pointer px-1.5 text-left font-semibold text-accent hover:underline';

/** El buscador del final de la lista: elegir un lugar añade la parada y deja el foco aquí para la siguiente. */
export function AddStop() {
  const store = useEditorStoreApi();
  const isEmpty = useEditorStore((s) => s.draft.chapters.length === 0);
  const day = useEditorStore(nextStopDay);
  const last = useEditorStore((s) => lastDay(s.draft));
  const [text, setText] = useState('');
  // Al colocar en el mapa, el buscador empieza de cero: que no lleguen los resultados de lo que se había escrito.
  const [searchKey, setSearchKey] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Con «Nuevo viaje» sobre este mismo viaje, también en el móvil: es la señal de que ha hecho algo.
  const asked = wantsSearchFocus(useLocation().state);

  useEffect(() => {
    if (asked || (store.getState().draft.chapters.length === 0 && isWideScreen())) input.current?.focus();
  }, [store, asked]);

  // En el móvil sube hasta arriba, para que los resultados queden por encima del teclado.
  const reveal = () => root.current?.scrollIntoView({ block: isWideScreen() ? 'nearest' : 'start' });
  const goToDay = (next: number | null) => {
    store.getState().setPendingDay(next);
    input.current?.focus();
  };

  return (
    <div id="add-stop" ref={root} className="mt-6 flex scroll-mt-3 flex-col" onFocus={(e) => (e.target === input.current ? reveal() : undefined)}>
      {isEmpty ? <p className="mb-5 text-body">Escribe los sitios en el orden en que fuisteis. Qué pasó en cada uno y las fotos, después.</p> : null}
      <PlaceCombobox
        key={searchKey}
        prominent
        label={isEmpty ? 'Primera parada' : `Siguiente parada, día ${day}`}
        text={text}
        onText={setText}
        inputRef={input}
        onChoose={(place) => {
          flushSync(() => store.getState().addPlace(place));
          reveal();
        }}
      />
      <div className="flex flex-col items-start">
        {isEmpty ? null : day === last ? (
          <button type="button" className={LINK} onClick={() => goToDay(day + 1)}>
            Pasar al día {day + 1}
          </button>
        ) : (
          <button type="button" className={LINK} onClick={() => goToDay(null)}>
            Volver al día {last}
          </button>
        )}
        <button
          type="button"
          className={`${LINK} text-sm font-normal! text-secondary!`}
          onClick={() => {
            store.getState().addStopOnMap(text.trim());
            setText('');
            setSearchKey((key) => key + 1);
          }}
        >
          {text.trim() === '' ? '¿No lo encuentras? Colócalo en el mapa' : `Colocar «${text.trim()}» en el mapa`}
        </button>
      </div>
    </div>
  );
}
