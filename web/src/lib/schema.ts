import { z } from '@/lib/zod';

/** `[lng, lat]`, el orden de GeoJSON y de MapLibre. */
export const coordsSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

/** Texto que no puede ser solo espacios: la misma regla que isBlank en el servidor. */
const nonBlank = z.string().refine((value) => value.trim().length > 0, 'No puede estar vacío.');

export const photoSchema = z.object({
  src: z.string().min(1),
  caption: nonBlank.optional(),
  date: z.iso.date().optional(),
  // Obligatorios para reservar espacio y evitar layout shift.
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  // Qué parte de la foto se ve cuando se recorta (`object-position`), en
  // porcentaje horizontal y vertical: "50% 62%". Sin él, centrada.
  focus: z
    .string()
    .regex(/^(\d{1,2}|100)% (\d{1,2}|100)%$/, 'Debe ser "x% y%", de 0 a 100.')
    .optional(),
});

export const travelModeSchema = z.enum(['bus', 'train', 'car', 'boat', 'plane', 'foot']);

/**
 * Una parada tal como llega en el documento del itinerario: anidada en su
 * capítulo y con el tramo de llegada dentro (`arrivalMode`, `arrivalVia`). La
 * primera parada del viaje no tiene llegada.
 */
export const stopSchema = z
  .object({
    id: z.string().min(1),
    name: nonBlank,
    country: z.string().regex(/^[A-Z]{2}$/, 'Debe ser un código ISO2 en mayúsculas.'),
    coords: coordsSchema,
    // Día del viaje, desde el 1. La fecha real es `startDate + día - 1`.
    dayStart: z.number().int().min(1),
    dayEnd: z.number().int().min(1).optional(),
    title: nonBlank,
    body: z.string(),
    photos: z.array(photoSchema).default([]),
    arrivalMode: travelModeSchema.optional(),
    // Solo para corregir tramos donde la curva quede mal.
    arrivalVia: z.array(coordsSchema).default([]),
  })
  .refine((stop) => stop.dayEnd === undefined || stop.dayStart <= stop.dayEnd, {
    message: 'El primer día no puede ser posterior al último.',
    path: ['dayEnd'],
  });

export const chapterSchema = z.object({
  id: z.string().min(1),
  title: nonBlank,
  subtitle: nonBlank.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Debe ser un color hex de 6 dígitos.'),
  stops: z.array(stopSchema).min(1),
});

export const tripSchema = z.object({
  title: z.string().min(1),
  // Sin fecha de inicio (un itinerario) se muestra «Día N».
  startDate: z.iso.date().optional(),
  /** Una o dos frases que presentan el viaje en la portada. */
  summary: z.string().min(1).optional(),
  chapters: z.array(chapterSchema).min(1),
});

export type Coords = z.infer<typeof coordsSchema>;
export type Photo = z.infer<typeof photoSchema>;
export type TravelMode = z.infer<typeof travelModeSchema>;

/** Lo que se escribe en el documento: los campos con `default` son opcionales. */
export type TripInput = z.input<typeof tripSchema>;

type ParsedStop = z.infer<typeof stopSchema>;

/** Parada ya cargada: aplanada, con el id del capítulo al que pertenece. */
export interface Stop extends ParsedStop {
  chapterId: string;
}

/** Capítulo ya cargado: sus días salen de los de sus paradas. */
export interface Chapter {
  id: string;
  title: string;
  subtitle?: string | undefined;
  color: string;
  dayStart: number;
  dayEnd: number;
}

/**
 * El viaje ya validado. `stops` es el orden canónico del viaje (el de los
 * capítulos y sus paradas en el documento); el tramo que llega a `stops[i]` es
 * su `arrivalMode`.
 */
export interface Trip {
  title: string;
  /** Una o dos frases que presentan el viaje en la portada. */
  summary?: string | undefined;
  startDate?: string | undefined;
  chapters: Chapter[];
  stops: Stop[];
}
