import type { ItineraryDocument } from '../lib/editor';

/** Un viaje antes y después de que lo cambie un asistente, para el e2e de la copia previa. */
type Chapter = ItineraryDocument['chapters'][number];
type Stop = Chapter['stops'][number];

const stop = (id: string, name: string, dayStart: number, coords: [number, number]): Stop => ({
  id,
  slug: id,
  name,
  title: name,
  country: 'IS',
  coords,
  dayStart,
  dayEnd: null,
  body: '',
  arrivalMode: dayStart === 1 ? null : 'car',
  arrivalVia: [],
  photos: [],
});

const chapter = (stops: Stop[]): Chapter => ({ id: 'c1', title: 'Sur', subtitle: null, color: '#0f766e', stops });

export interface TripSnapshot {
  title: string;
  chapters: Chapter[];
}

/** Como la dejó la persona. */
export const beforeAssistant: TripSnapshot = {
  title: 'Islandia corta',
  chapters: [chapter([stop('reikiavik', 'Reikiavik', 1, [-21.94, 64.15]), stop('vik', 'Vík', 2, [-19, 63.42]), stop('hofn', 'Höfn', 3, [-15.2, 64.25])])],
};

/** Como la dejó el asistente. */
export const afterAssistant: TripSnapshot = {
  title: 'Islandia exprés',
  chapters: [chapter([stop('reikiavik', 'Reikiavik', 1, [-21.94, 64.15]), stop('geysir', 'Geysir', 2, [-20.3, 64.31])])],
};
