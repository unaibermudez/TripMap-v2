import { describe, expect, it } from 'vitest';
import { fetchProfile, isPossibleUsername, profilePoints, profileStats, type PublicProfile } from '@/lib/publicProfile';
import { PAGE_SIZE, type PublicTrip } from '@/lib/publicTrips';

const trip = (id: number) => ({ id: String(id) }) as PublicTrip;

const profile = (page: number, ids: number[], totalItems: number): PublicProfile => ({
  username: 'ana',
  displayName: 'Ana',
  stats: { trips: totalItems, countries: 1, days: 2, stops: 3 },
  highlights: [],
  trips: { items: ids.map(trip), page, size: PAGE_SIZE, totalItems },
});

describe('fetchProfile', () => {
  it('junta las páginas sin repetir viajes', async () => {
    const pages = [profile(0, [1, 2], PAGE_SIZE + 1), profile(1, [2, 3], PAGE_SIZE + 1)];
    const result = await fetchProfile(async (page) => ({ status: 200, data: pages[page] }));
    expect(result !== null && result !== 'missing' && result.trips.items.map((t) => t.id)).toEqual(['1', '2', '3']);
  });

  it('distingue el que no existe del que no se ha podido leer', async () => {
    expect(await fetchProfile(async () => ({ status: 404 }))).toBe('missing');
    expect(await fetchProfile(async () => ({ status: 500 }))).toBeNull();
  });

  it('si falla una página posterior no da medio perfil', async () => {
    const result = await fetchProfile(async (page) => (page === 0 ? { status: 200, data: profile(0, [1], PAGE_SIZE + 1) } : { status: 500 }));
    expect(result).toBeNull();
  });
});

describe('profileStats', () => {
  it('pone cada rótulo en singular o plural', () => {
    expect(profileStats({ trips: 1, countries: 1, days: 1, stops: 1 }).map((s) => s.label)).toEqual(['Viaje', 'País', 'Día', 'Parada']);
    expect(profileStats({ trips: 0, countries: 2, days: 11, stops: 30 }).map((s) => s.label)).toEqual(['Viajes', 'Países', 'Días', 'Paradas']);
  });
});

describe('isPossibleUsername y profilePoints', () => {
  it('descarta lo que no puede ser un usuario', () => {
    expect(isPossibleUsername('ana-2')).toBe(true);
    for (const username of ['a/b', '..', 'a b', '']) expect(isPossibleUsername(username)).toBe(false);
  });

  it('solo da los viajes con punto', () => {
    expect(profilePoints([{ point: [1, 2] }, { point: null }, { point: [] }])).toEqual([[1, 2]]);
  });
});
