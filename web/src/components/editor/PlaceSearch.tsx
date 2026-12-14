import { useId, useState, type KeyboardEvent } from 'react';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { usePlaceSearch, type PlaceResult } from '@/components/editor/usePlaceSearch';
import { inputClass } from '@/components/SiteHeader';
import { roundCoords } from '@/lib/editorMap';
import { countryCodeOf, nextActiveIndex, type ListKey } from '@/lib/placeSearch';

const LIST_KEYS: readonly string[] = ['ArrowDown', 'ArrowUp', 'Home', 'End'];

function isListKey(key: string): key is ListKey {
  return LIST_KEYS.includes(key);
}

/** Busca un lugar y coloca en él la parada seleccionada. */
export function PlaceSearch({ stopId }: { stopId: string }) {
  const store = useEditorStoreApi();
  const uid = useId();
  const listId = `${uid}-list`;
  const { state, search, reset } = usePlaceSearch();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  // Si la parada ya está colocada (con un clic o a mano), el fallo del buscador deja de importar.
  const placed = useEditorStore((s) => s.draft.chapters.some((c) => c.stops.some((x) => x.id === stopId && x.coords.length === 2)));
  const results = state.status === 'done' ? state.results : [];
  const isExpanded = open && results.length > 0;

  const choose = (place: PlaceResult) => {
    const [lng, lat] = place.coords;
    if (lng === undefined || lat === undefined) return;
    const stop = store.getState().draft.chapters.flatMap((c) => c.stops).find((s) => s.id === stopId);
    const country = countryCodeOf(place.country);
    store.getState().updateStop(stopId, {
      coords: roundCoords(lng, lat),
      ...(country === null ? {} : { country }),
      ...(stop !== undefined && stop.name.trim() === '' ? { name: place.name } : {}),
    });
    setText('');
    setOpen(false);
    setActive(-1);
    reset();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isListKey(event.key) && results.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((current) => nextActiveIndex(current, event.key as ListKey, results.length));
    } else if (event.key === 'Enter') {
      const place = isExpanded ? results[active] : undefined;
      // Sin opción activa, Enter no debe enviar nada ni elegir por sorpresa.
      event.preventDefault();
      if (place !== undefined) choose(place);
    } else if (event.key === 'Escape' && isExpanded) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${uid}-input`} className="text-sm text-secondary-strong">
        Buscar lugar
      </label>
      <div className="relative">
        <input
          id={`${uid}-input`}
          type="text"
          role="combobox"
          autoComplete="off"
          className={inputClass}
          value={text}
          aria-expanded={isExpanded}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={isExpanded && active >= 0 ? `${uid}-opt-${active}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
            search(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
        />
        <ul
          id={listId}
          role="listbox"
          aria-label="Resultados de la búsqueda"
          hidden={!isExpanded}
          className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-[3px] border border-hairline bg-black text-sm"
        >
          {results.map((place, i) => (
            <li
              key={`${place.displayName}-${i}`}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 text-body ${i === active ? 'bg-white/10 text-title' : ''}`}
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
      <p role="status" aria-live="polite" className={`text-sm ${state.status === 'error' ? 'text-red-300' : 'text-body'}`}>
        {state.status === 'loading' ? 'Buscando…' : null}
        {state.status === 'error' && !placed ? state.message : null}
        {state.status === 'done' && state.results.length === 0 ? 'Sin resultados' : null}
      </p>
    </div>
  );
}
