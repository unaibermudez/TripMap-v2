import { describe, expect, it } from 'vitest';
import {
  chapterDetail,
  chapterEyebrow,
  chapterStartLabel,
  chipEyebrow,
  endSummary,
  galleryCounter,
  galleryLabel,
  introStats,
  legendDetail,
  minimapLabel,
  photoAlt,
  photoLabel,
  stepTargets,
  stopCounter,
  arrivalSummary,
  cardEyebrow,
  sheetEyebrow,
  tripProgress,
} from '@/lib/panelText';
import type { Trip } from '@/lib/schema';
import { testStop, testTrip } from '@/lib/testing';
import { chapterSegments } from '@/lib/timeline';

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
  it('el día y el número de parada, en la tarjeta y en la hoja', () => {
    expect(cardEyebrow({ dayStart: 2 }, 2, 14)).toBe('Día 2 · 3 de 14');
    expect(sheetEyebrow({ dayStart: 2, dayEnd: 3 }, 2, 14)).toBe('Días 2–3 · parada 3 de 14');
  });

  it('la llegada, con los kilómetros si se saben', () => {
    expect(arrivalSummary(2, 'car', 17_200)).toBe('17 km en coche');
    expect(arrivalSummary(2, 'plane', undefined)).toBe('En avión');
    expect(arrivalSummary(0, undefined, undefined)).toBe('Aquí empieza el viaje');
    expect(arrivalSummary(3, undefined, undefined)).toBe('');
  });
});

describe('stopCounter y chipEyebrow', () => {
  it('cuentan con ceros delante', () => {
    expect(stopCounter(3, 9)).toBe('Parada 04 / 09');
    expect(chipEyebrow('Círculo Dorado', 3, 9)).toBe('Círculo Dorado · 04 / 09');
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

describe('legendDetail', () => {
  it('fechas cortas del capítulo y número de paradas', () => {
    const [norte, sur] = chapterSegments(makeTrip());
    expect(norte && legendDetail('2026-04-29', norte)).toBe('29 abr – 1 may · 2');
    expect(sur && legendDetail('2026-04-29', sur)).toBe('1 may · 1');
    expect(norte && legendDetail(undefined, norte)).toBe('Días 1–3 · 2');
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

  it('en singular cuando hay uno', () => {
    const trip = makeTrip();
    const one = { ...trip, stops: trip.stops.slice(0, 1), chapters: trip.chapters.slice(0, 1) };
    expect(introStats(one)).toEqual([
      { value: 1, label: 'día' },
      { value: 1, label: 'parada' },
      { value: 1, label: 'capítulo' },
    ]);
  });
});

describe('textos de capítulo, progreso y cierre', () => {
  it('la línea del capítulo y la cabecera de su primera parada', () => {
    expect(chapterEyebrow(3, 6, 'Glaciares del sureste')).toBe('Cap. 3 de 6 · Glaciares del sureste');
    expect(chapterStartLabel(4, 6)).toBe('Empieza el capítulo 4 de 6');
  });

  it('el detalle del capítulo dice sus fechas y cuántas paradas tiene', () => {
    const [norte, sur] = chapterSegments(makeTrip());
    expect(norte && chapterDetail(makeTrip().startDate, norte)).toBe('29 abr – 1 may · 2 paradas');
    expect(sur && chapterDetail(makeTrip().startDate, sur)).toBe('1 may · 1 parada');
  });

  it('el progreso cuenta la parada actual y no se sale de 0 a 1', () => {
    expect(tripProgress(0, 4)).toBe(0.25);
    expect(tripProgress(3, 4)).toBe(1);
    expect(tripProgress(9, 4)).toBe(1);
    expect(tripProgress(0, 0)).toBe(0);
  });

  it('el cierre resume paradas, días, capítulos y fechas', () => {
    expect(endSummary(makeTrip())).toEqual({
      title: '3 paradas en 3 días',
      detail: '2 capítulos · 29 abr – 1 may 2026',
    });
  });
});
