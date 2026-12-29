import { describe, expect, it } from 'vitest';
import { cardEntry, fetchAllTrips, PAGE_SIZE, type PublicTrip, type PublicTripPage } from '@/lib/publicTrips';

const trip = (slug: string, point: number[] | null = [1, 2]): PublicTrip => ({
  id: slug, slug, title: slug, description: null, kind: 'JOURNEY', startDate: null, days: 1, stops: 1,
  coverSrc: null, coverWidth: null, coverHeight: null, coverFocus: null, authorUsername: null, authorDisplayName: null, point,
});

const page = (index: number, totalItems: number): PublicTripPage => ({ items: [trip(`t${index}`)], page: index, size: PAGE_SIZE, totalItems });

describe('fetchAllTrips', () => {
  it('recorre todas las páginas, en orden', async () => {
    const asked: number[] = [];
    const trips = await fetchAllTrips(async (index) => {
      asked.push(index);
      return page(index, 2 * PAGE_SIZE + 1);
    });
    expect(asked).toEqual([0, 1, 2]);
    expect(trips?.map(({ slug }) => slug)).toEqual(['t0', 't1', 't2']);
  });

  it('un viaje repetido entre dos páginas sale una vez', async () => {
    const trips = await fetchAllTrips(async (index) => ({ ...page(index, PAGE_SIZE + 1), items: [trip('a'), trip(`t${index}`)] }));
    expect(trips?.map(({ slug }) => slug)).toEqual(['a', 't0', 't1']);
  });

  it('sin viajes no pide más que la primera', async () => {
    const asked: number[] = [];
    const trips = await fetchAllTrips(async (index) => {
      asked.push(index);
      return { items: [], page: 0, size: PAGE_SIZE, totalItems: 0 };
    });
    expect(asked).toEqual([0]);
    expect(trips).toEqual([]);
  });

  it('si falla cualquier página no hay lista a medias', async () => {
    expect(await fetchAllTrips(async () => undefined)).toBeNull();
    expect(await fetchAllTrips(async (index) => (index === 1 ? undefined : page(index, PAGE_SIZE + 1)))).toBeNull();
  });
});

describe('cardEntry', () => {
  it('usa el punto como recorrido de la portada sin foto', () => {
    expect(cardEntry(trip('a')).trace).toEqual([[1, 2]]);
    expect(cardEntry(trip('a', null)).trace).toEqual([]);
  });
});
