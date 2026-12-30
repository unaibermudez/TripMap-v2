import { describe, expect, it } from 'vitest';
import { dayGroups, drivingLabel, filterDayGroups, searchKey, tripSummary } from '@/lib/days';
import type { Chapter, Stop } from '@/lib/schema';

const stop = (id: string, chapterId: string, dayStart: number, extra: Partial<Stop> = {}): Stop => ({
  id,
  chapterId,
  name: id,
  country: 'IS',
  coords: [0, 0],
  dayStart,
  title: `Título de ${id}`,
  body: '',
  photos: [],
  arrivalVia: [],
  ...extra,
});

const chapters: Chapter[] = [
  { id: 'a', title: 'Norte', color: '#ffffff', dayStart: 1, dayEnd: 2 },
  { id: 'b', title: 'Sur', color: '#000000', dayStart: 2, dayEnd: 5 },
];

const trip = {
  chapters,
  stops: [
    stop('Þingvellir', 'a', 1),
    stop('Geysir', 'a', 2, { arrivalMode: 'car', title: 'El géiser que no falla' }),
    stop('Vík', 'b', 2, { arrivalMode: 'car' }),
    stop('Höfn', 'b', 4, { dayEnd: 5, arrivalMode: 'boat' }),
  ],
};

describe('dayGroups', () => {
  it('agrupa por el día de inicio, con los capítulos de cada día', () => {
    expect(dayGroups(trip).map((g) => [g.day, g.label, g.chapters, g.stops.map((s) => s.index)])).toEqual([
      [1, 'Día 1', 'Norte', [0]],
      [2, 'Día 2', 'Norte · Sur', [1, 2]],
      [4, 'Días 4–5', 'Sur', [3]],
    ]);
  });

  it('sin dividir en capítulos no se nombra ninguno', () => {
    const undivided: Chapter[] = [{ id: 'a', title: 'Capítulo 1', color: '#ffffff', dayStart: 1, dayEnd: 1 }];
    expect(dayGroups({ chapters: undivided, stops: [stop('a', 'a', 1)] })[0]?.chapters).toBe('');
  });

  it('una sola parada de varios días no estira el nombre del día', () => {
    const stops = [stop('a', 'a', 1), stop('b', 'a', 1, { dayEnd: 2 })];
    expect(dayGroups({ chapters, stops })[0]?.label).toBe('Día 1');
  });

  it('solo da fechas reales con fecha de inicio', () => {
    expect(dayGroups(trip)[0]?.date).toBeUndefined();
    expect(dayGroups({ ...trip, startDate: '2026-04-29' })[2]?.date).toBe('Del 2 al 3 de mayo');
  });
});

describe('búsqueda', () => {
  const names = (query: string) => filterDayGroups(dayGroups(trip), query).flatMap((g) => g.stops.map((s) => s.stop.name));

  it('no distingue tildes, mayúsculas ni letras islandesas', () => {
    expect(searchKey(' HÖFN ')).toBe('hofn');
    expect(names('thingv')).toEqual(['Þingvellir']);
    expect(names('vik')).toEqual(['Vík']);
  });

  it('busca en el nombre y en el título', () => {
    expect(names('geiser')).toEqual(['Geysir']);
  });

  it('sin texto da todo y sin coincidencias, nada', () => {
    expect(names('')).toHaveLength(4);
    expect(filterDayGroups(dayGroups(trip), 'zzz')).toEqual([]);
  });
});

describe('tripSummary', () => {
  it('cuenta días y paradas y dice el modo principal', () => {
    expect(tripSummary(trip)).toBe('5 días · 4 paradas · en coche');
  });

  it('en singular y sin modo si no hay llegadas', () => {
    expect(tripSummary({ stops: [stop('x', 'a', 1)] })).toBe('1 día · 1 parada');
  });
});

describe('kilómetros en coche', () => {
  const leg = (id: string, dayStart: number, arrivalMode: Stop['arrivalMode'], dayEnd?: number): Stop => ({
    ...stop(id, 'a', dayStart),
    ...(dayEnd === undefined ? {} : { dayEnd }),
    ...(arrivalMode === undefined ? {} : { arrivalMode }),
  });
  const stops = [leg('a', 1, undefined), leg('b', 1, 'car'), leg('c', 2, 'car', 4), leg('d', 2, 'boat'), leg('e', 5, 'car')];
  const distances = { b: 40_000, c: 65_000, d: 9_000, e: 1_000 };

  it('suma solo los tramos en coche con ruta por carretera', () => {
    expect(drivingLabel(stops, distances)).toBe('106 km en coche');
    expect(drivingLabel(stops, {})).toBeUndefined();
  });

  it('si falta la ruta de un tramo en coche, lo dice; sin ninguna, no hay cifra', () => {
    expect(drivingLabel(stops, { b: 40_000 })).toBe('al menos 40 km en coche');
    expect(drivingLabel(stops, { d: 9_000 })).toBeUndefined();
    expect(tripSummary({ stops }, { b: 40_000 })).toBe('5 días · 5 paradas · al menos 40 km en coche');
    expect(tripSummary({ stops }, { b: 40_000 }, true)).toBe('5 días · al menos 40 km en coche');
    expect(tripSummary({ stops }, distances, true)).toBe('5 días · 5 paradas · 106 km en coche');
  });

  it('cada tramo cuenta el día en que empieza la parada a la que llega', () => {
    const groups = dayGroups({ stops, chapters: trip.chapters, startDate: undefined }, distances);
    expect(groups.map((group) => group.driving)).toEqual(['40 km en coche', '65 km en coche', '1,0 km en coche']);
  });

  it('el total va en el resumen, aunque el coche no sea el modo principal', () => {
    expect(tripSummary({ stops }, distances)).toBe('5 días · 5 paradas · 106 km en coche');
    const boats = [leg('a', 1, undefined), leg('b', 1, 'car'), leg('c', 1, 'boat'), leg('d', 1, 'boat')];
    expect(tripSummary({ stops: boats }, distances)).toBe('1 día · 4 paradas · en barco · 40 km en coche');
  });
});
