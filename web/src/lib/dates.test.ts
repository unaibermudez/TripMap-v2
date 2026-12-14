import { describe, expect, it } from 'vitest';
import {
  dayToIso,
  formatDateRange,
  formatDayLabel,
  formatDays,
  formatShortDay,
  formatShortRange,
  tripDateRange,
  tripDayCount,
} from '@/lib/dates';

describe('formatShortDay', () => {
  it('da el día y el mes, sin cero delante', () => {
    expect(formatShortDay('2023-01-05')).toBe('5 ene');
  });

  it('no corre la fecha por el huso horario', () => {
    // `new Date('2023-01-01')` es medianoche UTC, que en Madrid o en Nuakchot
    // se leería como el 31 de diciembre.
    expect(formatShortDay('2023-01-01')).toBe('1 ene');
    expect(formatShortDay('2023-12-31')).toBe('31 dic');
  });

  it('rechaza lo que no sea una fecha ISO', () => {
    expect(() => formatShortDay('2023-1-5')).toThrow(/YYYY-MM-DD/);
    expect(() => formatShortDay('')).toThrow(/YYYY-MM-DD/);
  });

  it('rechaza un mes que no existe', () => {
    expect(() => formatShortDay('2023-13-01')).toThrow(/13/);
  });
});

describe('formatDateRange', () => {
  it('sin fecha de fin da una fecha suelta', () => {
    expect(formatDateRange('2023-01-10')).toBe('10 ene 2023');
  });

  it('con el mismo día en los dos extremos no repite la fecha', () => {
    expect(formatDateRange('2023-01-10', '2023-01-10')).toBe('10 ene 2023');
  });

  it('dentro del mismo mes solo repite los días', () => {
    expect(formatDateRange('2023-01-10', '2023-01-14')).toBe('10–14 ene 2023');
  });

  it('dentro del mismo año no repite el año', () => {
    expect(formatDateRange('2023-01-27', '2023-02-02')).toBe('27 ene – 2 feb 2023');
  });

  it('entre años distintos escribe las dos fechas enteras', () => {
    expect(formatDateRange('2023-11-30', '2024-04-05')).toBe('30 nov 2023 – 5 abr 2024');
  });
});

describe('formatShortRange', () => {
  it('sin fin, o con el mismo día, es una fecha suelta sin año', () => {
    expect(formatShortRange('2026-05-01')).toBe('1 may');
    expect(formatShortRange('2026-05-01', '2026-05-01')).toBe('1 may');
  });

  it('dentro del mismo mes solo repite los días', () => {
    expect(formatShortRange('2023-01-10', '2023-01-14')).toBe('10–14 ene');
  });

  it('entre meses del mismo año da los dos días con su mes', () => {
    expect(formatShortRange('2026-04-29', '2026-05-01')).toBe('29 abr – 1 may');
  });

  it('entre años distintos sí escribe los años', () => {
    expect(formatShortRange('2023-12-30', '2024-01-02')).toBe('30 dic 2023 – 2 ene 2024');
  });
});

describe('dayToIso', () => {
  it('el día 1 es la fecha de inicio', () => {
    expect(dayToIso('2026-04-29', 1)).toBe('2026-04-29');
  });

  it('cruza meses y años', () => {
    expect(dayToIso('2026-04-29', 3)).toBe('2026-05-01');
    expect(dayToIso('2026-12-30', 4)).toBe('2027-01-02');
  });

  it('respeta los años bisiestos', () => {
    expect(dayToIso('2024-02-28', 2)).toBe('2024-02-29');
    expect(dayToIso('2023-02-28', 2)).toBe('2023-03-01');
  });
});

describe('formatDays', () => {
  it('con fecha de inicio da fechas reales', () => {
    expect(formatDays('2026-04-29', 1)).toBe('29 abr 2026');
    expect(formatDays('2026-04-29', 1, 3)).toBe('29 abr – 1 may 2026');
    expect(formatDays('2026-04-29', 1, 3, 'short')).toBe('29 abr – 1 may');
  });

  it('sin fecha de inicio da «Día N»', () => {
    expect(formatDays(undefined, 3)).toBe('Día 3');
    expect(formatDays(undefined, 3, 3)).toBe('Día 3');
    expect(formatDays(undefined, 3, 5, 'short')).toBe('Días 3–5');
  });
});

describe('formatDayLabel', () => {
  it('es el día corto o «Día N»', () => {
    expect(formatDayLabel('2026-04-29', 2)).toBe('30 abr');
    expect(formatDayLabel(undefined, 2)).toBe('Día 2');
  });
});

describe('tripDateRange', () => {
  const startDate = '2026-04-29';

  it('va del día más temprano al más tardío aunque las paradas no estén en orden', () => {
    const stops = [
      { dayStart: 2 },
      { dayStart: 1, dayEnd: 1 },
      { dayStart: 3, dayEnd: 5 },
      { dayStart: 4 },
    ];
    expect(tripDateRange({ startDate, stops })).toBe('29 abr – 3 may 2026');
  });

  it('con una sola parada de un día es esa fecha', () => {
    expect(tripDateRange({ startDate: '2026-05-01', stops: [{ dayStart: 1 }] })).toBe('1 may 2026');
  });

  it('admite el formato corto, sin año, para el título en móvil', () => {
    const stops = [{ dayStart: 1 }, { dayStart: 2, dayEnd: 3 }];
    expect(tripDateRange({ startDate, stops }, 'short')).toBe('29 abr – 1 may');
  });

  it('sin fecha de inicio da el rango de días', () => {
    expect(tripDateRange({ stops: [{ dayStart: 1 }, { dayStart: 2, dayEnd: 4 }] })).toBe('Días 1–4');
  });
});

describe('tripDayCount', () => {
  it('cuenta el primer y el último día del viaje', () => {
    const trip = { stops: [{ dayStart: 1 }, { dayStart: 4, dayEnd: 5 }, { dayStart: 11 }] };
    expect(tripDayCount(trip)).toBe(11);
  });

  it('un viaje de un solo día dura uno', () => {
    expect(tripDayCount({ stops: [{ dayStart: 3 }] })).toBe(1);
  });
});
