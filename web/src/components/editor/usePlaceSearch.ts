import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { createPlaceSearch, RESULT_LIMIT, type PlaceSearchMachine, type SearchState } from '@/lib/placeSearch';

export type { PlaceResult, SearchState } from '@/lib/placeSearch';

function newMachine(onState: (state: SearchState) => void): PlaceSearchMachine {
  return createPlaceSearch(
    {
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout> | undefined),
      fetchPlaces: async (query, signal) => {
        const { data, response } = await api.GET('/api/v1/geocode', {
          params: { query: { q: query, limit: String(RESULT_LIMIT) } },
          signal,
        });
        return { status: response.status, data };
      },
    },
    onState,
  );
}

/** Envoltorio de `createPlaceSearch` para React: la lógica está en `lib/placeSearch.ts`. */
export function usePlaceSearch() {
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const [machine] = useState(() => newMachine(setState));
  useEffect(() => machine.cancel, [machine]);
  return { state, search: machine.search, reset: machine.reset };
}
