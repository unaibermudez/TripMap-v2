import { useMemo } from 'react';
import { DayList } from '@/components/DayList';
import { useTripStore } from '@/components/TripStoreProvider';
import { dayGroups, filterDayGroups } from '@/lib/days';

/** Las paradas que casan con la búsqueda, por día, o el aviso de que no hay ninguna. */
export function SearchResults({ query, onPick }: { query: string; onPick: (index: number) => void }) {
  const trip = useTripStore((state) => state.trip);
  const distances = useTripStore((state) => state.distances);
  const groups = useMemo(() => dayGroups(trip, distances), [trip, distances]);
  const found = filterDayGroups(groups, query);

  return (
    <>
      <DayList groups={found} onPick={onPick} />
      <p role="status" className="px-4 pt-4 text-[15px] text-secondary empty:p-0">
        {found.length === 0 ? `No hay ninguna parada con «${query.trim()}».` : ''}
      </p>
    </>
  );
}
