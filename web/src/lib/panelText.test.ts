import { describe, expect, it } from 'vitest';
import {
  chapterDetail,
  chapterStartLabel,
  endSummary,
  galleryCounter,
  galleryLabel,
  introStats,
  minimapLabel,
  photoAlt,
  photoLabel,
  stepTargets,
  arrivalSummary,
  cardEyebrow,
  fromPrevious,
  stopPosition,
  writtenStopDate,
  stopDayLabel,
} from '@/lib/panelText';
import type { Trip } from '@/lib/schema';
import { testStop, testTrip } from '@/lib/testing';
import { chapterSegments } from '@/lib/chapterSegments';

/** Tres paradas: dos en "norte" y una en "sur". */
function makeTrip(): Trip {
  return testTrip(
    [
      [
        'norte',
        [
          testStop('a', [0, 0], { name: 'Alfa', country: 'IS', title: 'A', dayStart: 1 }),
          testStop('b', [1, 0], { name: 'Beta', country: 'IS', title: 'B', dayStart: 2, dayEnd: 3 }),
        ],
      ],
      ['sur', [testStop('c', [2, 0], { name: 'Gamma', country: 'IS', title: 'C', dayStart: 3 })]],
    ],
    '2026-04-29',
  );
}
describe('textos de móvil', () => {
  it('el día y el número de parada, en la tarjeta', () => {
    expect(cardEyebrow(undefined, { dayStart: 2 }, 2, 14)).toBe('Día 2 · 3 de 14');
  });

  it('con fecha de inicio, la fecha corta en la tarjeta', () => {
    expect(cardEyebrow('2026-04-29', { dayStart: 3 }, 8, 30)).toBe('Vie 1 may · 9 de 30');
  });

  it('bajo el nombre, la fecha escrita entera y sin año', () => {
    expect(writtenStopDate('2026-04-29', { dayStart: 4 })).toBe('Sábado 2 de mayo');
    expect(writtenStopDate('2026-04-29', { dayStart: 4, dayEnd: 4 })).toBe('Sábado 2 de mayo');
    expect(writtenStopDate(undefined, { dayStart: 4 })).toBeUndefined();
  });

  it('una parada de varios días, con el rango escrito', () => {
    expect(writtenStopDate('2026-04-29', { dayStart: 4, dayEnd: 6 })).toBe('Del 2 al 4 de mayo');
    expect(writtenStopDate('2026-04-29', { dayStart: 2, dayEnd: 4 })).toBe('Del 30 de abril al 2 de mayo');
    expect(writtenStopDate('2026-12-31', { dayStart: 1, dayEnd: 2 })).toBe('Del 31 de diciembre al 1 de enero');
  });

  it('el día y la posición, debajo de la fecha', () => {
    expect(stopPosition({ dayStart: 4 }, 14, 30)).toBe('Día 4, parada 15 de 30');
    expect(stopPosition({ dayStart: 2, dayEnd: 3 }, 2, 14)).toBe('Días 2–3, parada 3 de 14');
  });

  it('de dónde se viene, con los kilómetros si se saben', () => {
    const previous = { name: 'Glaciar Svínafellsjökull' };
    expect(fromPrevious(previous, 'car', 54_200)).toBe('54 km en coche desde Glaciar Svínafellsjökull');
    expect(fromPrevious(previous, 'boat', undefined)).toBe('En barco desde Glaciar Svínafellsjökull');
    expect(fromPrevious(previous, undefined, undefined)).toBe('');
    expect(fromPrevious(undefined, 'plane', 2_000_000)).toBe('');
  });

  it('una parada de varios días, sin día de la semana ni año', () => {
    expect(stopDayLabel('2026-04-29', { dayStart: 3, dayEnd: 4 })).toBe('1–2 may');
    expect(stopDayLabel('2026-04-29', { dayStart: 2, dayEnd: 3 })).toBe('30 abr – 1 may');
    expect(stopDayLabel('2026-12-31', { dayStart: 1, dayEnd: 2 })).toBe('31 dic – 1 ene');
  });

  it('la llegada, con los kilómetros si se saben', () => {
    expect(arrivalSummary(2, 'car', 17_200)).toBe('17 km en coche');
    expect(arrivalSummary(2, 'plane', undefined)).toBe('En avión');
    expect(arrivalSummary(0, undefined, undefined)).toBe('Aquí empieza el viaje');
    expect(arrivalSummary(3, undefined, undefined)).toBe('');
  });
});

describe('stepTargets', () => {
  it('en medio, las dos vecinas', () => {
    expect(stepTargets(makeTrip(), 1)).toEqual({
      previous: { name: 'Alfa', exists: true },
      next: { name: 'Gamma', exists: true },
    });
  });

  it('en los extremos, el inicio y el fin del viaje, desactivados', () => {
    const trip = makeTrip();
    expect(stepTargets(trip, 0).previous).toEqual({ name: 'Inicio del viaje', exists: false });
    expect(stepTargets(trip, 0).next).toEqual({ name: 'Beta', exists: true });
    expect(stepTargets(trip, 2).next).toEqual({ name: 'Fin del viaje', exists: false });
  });
});

describe('photoLabel y photoAlt', () => {
  it('numera desde 1 y añade el pie', () => {
    expect(photoLabel('Ver foto', 0, { caption: 'El lago verde' })).toBe('Ver foto 1: El lago verde');
    expect(photoLabel('Ver foto', 5, { caption: 'El cráter' })).toBe('Ver foto 6: El cráter');
  });

  it('sin pie, solo el número', () => {
    expect(photoLabel('Ver foto', 2, {})).toBe('Ver foto 3');
    expect(photoLabel('Ver foto', 2, { caption: '' })).toBe('Ver foto 3');
  });

  it('con pie el alt va vacío: lo describe el figcaption', () => {
    expect(photoAlt({ caption: 'El lago verde' }, 'Kerið')).toBe('');
  });

  it('sin pie el alt dice de dónde es la foto', () => {
    expect(photoAlt({}, 'Kerið')).toBe('Foto de Kerið');
  });
});

describe('textos de la galería', () => {
  it('el nombre del diálogo dice de qué parada son las fotos', () => {
    expect(galleryLabel('Þingvellir')).toBe('Fotos de Þingvellir');
  });

  it('el minimapa de la galería se nombra por la parada', () => {
    expect(minimapLabel('Þingvellir')).toBe('Ubicación de Þingvellir en el mapa');
  });

  it('el contador numera desde 1, sin ceros delante', () => {
    expect(galleryCounter(0, 6)).toBe('Foto 1 de 6');
    expect(galleryCounter(2, 6)).toBe('Foto 3 de 6');
    expect(galleryCounter(11, 12)).toBe('Foto 12 de 12');
  });

  it('la miniatura lleva el número y, si lo hay, el pie', () => {
    expect(photoLabel('Foto', 2, { caption: 'La falla entre placas' })).toBe(
      'Foto 3: La falla entre placas',
    );
    expect(photoLabel('Foto', 0, {})).toBe('Foto 1');
    expect(photoLabel('Foto', 0, { caption: '' })).toBe('Foto 1');
  });
});

describe('introStats', () => {
  it('días, paradas y capítulos del viaje', () => {
    expect(introStats(makeTrip())).toEqual([
      { value: 3, label: 'días' },
      { value: 3, label: 'paradas' },
      { value: 2, label: 'capítulos' },
    ]);
  });

  it('en singular cuando hay uno, y sin contar un solo capítulo', () => {
    const trip = makeTrip();
    const one = { ...trip, stops: trip.stops.slice(0, 1), chapters: trip.chapters.slice(0, 1) };
    expect(introStats(one)).toEqual([
      { value: 1, label: 'día' },
      { value: 1, label: 'parada' },
    ]);
  });
});

describe('textos de capítulo y cierre', () => {
  it('la cabecera de la primera parada de un capítulo', () => {
    expect(chapterStartLabel(4, 6)).toBe('Empieza el capítulo 4 de 6');
  });

  it('el detalle del capítulo dice sus fechas y cuántas paradas tiene', () => {
    const [norte, sur] = chapterSegments(makeTrip());
    expect(norte && chapterDetail(makeTrip().startDate, norte)).toBe('29 abr – 1 may · 2 paradas');
    expect(sur && chapterDetail(makeTrip().startDate, sur)).toBe('1 may · 1 parada');
  });

  it('el cierre resume paradas, días, capítulos y fechas', () => {
    expect(endSummary(makeTrip())).toEqual({
      title: '3 paradas en 3 días',
      chapters: '2 capítulos',
      dates: '29 abr – 1 may 2026',
    });
  });

  it('el cierre calla el capítulo único y las fechas que no hay, y dice bien los singulares', () => {
    const one = testTrip([['norte', [testStop('sola', [0, 0], { name: 'Sola', country: 'IS', dayStart: 1 })]]]);
    expect(endSummary(one)).toEqual({
      title: '1 parada en 1 día',
      chapters: undefined,
      dates: undefined,
    });
  });
});
