import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { usePlaceSearch, type PlaceResult } from '@/components/editor/usePlaceSearch';
import { inputClass } from '@/lib/fieldClass';
import { roundCoords } from '@/lib/editorMap';
import { countryCodeOf, nextActiveIndex, type ListKey } from '@/lib/placeSearch';

const LIST_KEYS: readonly string[] = ['ArrowDown', 'ArrowUp', 'Home', 'End'];

function isListKey(key: string): key is ListKey {
  return LIST_KEYS.includes(key);
}

/** Un resultado del buscador listo para una parada. */
export interface ChosenPlace {
  name: string;
  country: string | null;
  coords: [number, number];
}

interface PlaceComboboxProps {
  label: string;
  /** Lo escrito lo guarda quien lo usa, que puede necesitarlo si el buscador no lo encuentra. */
  text: string;
  onText: (text: string) => void;
  onChoose: (place: ChosenPlace) => void;
  /** El buscador grande del final de la lista: Enter elige el primer resultado y la lista empuja lo de debajo. */
  prominent?: boolean;
  /** Con la parada ya colocada, el fallo del buscador deja de importar. */
  hideError?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}

/** Busca un lugar y elige uno de los resultados con el ratón, el dedo o el teclado. */
export function PlaceCombobox({ label, text, onText, onChoose, prominent = false, hideError = false, inputRef }: PlaceComboboxProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const list = useRef<HTMLUListElement>(null);
  const { state, search, reset } = usePlaceSearch();
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState(-1);
  const results = state.status === 'done' ? state.results : [];
  const isExpanded = open && results.length > 0;
  const active = moved === -1 && prominent ? 0 : moved;

  // La lista empuja el contenido en vez de taparlo: al salir, que no quede por debajo del borde.
  useEffect(() => {
    if (isExpanded && prominent) list.current?.scrollIntoView({ block: 'nearest' });
  }, [isExpanded, prominent]);

  const choose = (place: PlaceResult) => {
    const [lng, lat] = place.coords;
    if (lng === undefined || lat === undefined) return;
    onText('');
    setOpen(false);
    setMoved(-1);
    reset();
    onChoose({ name: place.name, country: countryCodeOf(place.country), coords: roundCoords(lng, lat) });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const { key } = event;
    if (isListKey(key) && results.length > 0) {
      event.preventDefault();
      setOpen(true);
      setMoved(nextActiveIndex(active, key, results.length));
    } else if (key === 'Enter') {
      const place = isExpanded ? results[active] : undefined;
      // Sin opción activa, Enter no debe enviar nada ni elegir por sorpresa.
      event.preventDefault();
      if (place !== undefined) choose(place);
    } else if (key === 'Escape' && isExpanded) {
      event.preventDefault();
      setOpen(false);
      setMoved(-1);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${uid}-input`} className={prominent ? 'font-semibold text-title' : 'text-sm text-secondary-strong'}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={`${uid}-input`}
          type="text"
          role="combobox"
          autoComplete="off"
          enterKeyHint="search"
          className={
            prominent
              ? 'h-13 w-full rounded-full border border-line bg-plate px-5 text-base text-ui placeholder:text-muted focus-visible:ring-[3px] focus-visible:ring-accent focus-visible:outline-none'
              : inputClass
          }
          {...(prominent ? { placeholder: 'Busca un lugar' } : {})}
          value={text}
          aria-expanded={isExpanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={isExpanded && active >= 0 ? `${uid}-opt-${active}` : undefined}
          onChange={(e) => {
            onText(e.target.value);
            setOpen(true);
            setMoved(-1);
            search(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        />
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Resultados de la búsqueda"
          hidden={!isExpanded}
          className={
            prominent
              ? 'mt-2 overflow-hidden rounded-lg border border-line bg-raised'
              : 'absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-sm border border-line bg-raised text-sm'
          }
        >
          {results.map((place, i) => (
            <li
              key={`${place.displayName}-${i}`}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex min-h-11 cursor-pointer flex-col justify-center px-4 py-2 hover:bg-white/5 ${i === active ? 'bg-white/10 text-title' : 'text-body'}`}
              // mousedown y no click: el blur del input cerraría la lista antes.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(place);
              }}
            >
              {place.displayName}
            </li>
          ))}
        </ul>
      </div>
      <p role="status" aria-live="polite" className={`text-sm ${state.status === 'error' ? 'text-error' : 'text-body'}`}>
        {state.status === 'loading' ? 'Buscando…' : null}
        {state.status === 'error' && !hideError ? state.message : null}
        {state.status === 'done' && state.results.length === 0 ? 'Sin resultados' : null}
      </p>
    </div>
  );
}

/** Busca un lugar y mueve a él una parada que ya existe. */
export function PlaceSearch({ stopId }: { stopId: string }) {
  const store = useEditorStoreApi();
  const [text, setText] = useState('');
  const placed = useEditorStore((s) => s.draft.chapters.some((c) => c.stops.some((x) => x.id === stopId && x.coords.length === 2)));

  const choose = ({ name, country, coords }: ChosenPlace) => {
    const stop = store.getState().draft.chapters.flatMap((c) => c.stops).find((s) => s.id === stopId);
    store.getState().updateStop(stopId, {
      coords,
      ...(country === null ? {} : { country }),
      ...(stop !== undefined && stop.name.trim() === '' ? { name, ...(stop.title.trim() === '' ? { title: name } : {}) } : {}),
    });
  };

  return <PlaceCombobox label="Buscar lugar" text={text} onText={setText} onChoose={choose} hideError={placed} />;
}
