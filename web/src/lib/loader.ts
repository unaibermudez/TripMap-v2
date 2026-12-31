import { z } from '@/lib/zod';
import { tripSchema, type Chapter, type Stop, type Trip } from '@/lib/schema';

export class TripDataError extends Error {
  override readonly name = 'TripDataError';

  constructor(message: string) {
    super(message);
  }
}

function fail(message: string): never {
  throw new TripDataError(message);
}

function formatZodError(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(raíz)';
    return `  ${path}: ${issue.message}`;
  });
  return `Los datos del viaje no cumplen el esquema:\n${lines.join('\n')}`;
}

/** Una regla incumplida, con un JSON Pointer al campo dentro del itinerario, como en el servidor. */
export interface ItineraryViolation {
  pointer: string;
  message: string;
}

interface CoherenceStop {
  id: string;
  arrivalMode?: string | null | undefined;
  arrivalVia?: readonly unknown[] | undefined;
}

interface CoherenceChapter {
  id: string;
  stops: readonly CoherenceStop[];
}

/**
 * Las reglas que el esquema no puede expresar porque cruzan entidades: ids
 * únicos y que la primera parada no tenga llegada y todas las demás sí. Los
 * punteros son los del servidor: el id repetido se señala en su segunda
 * aparición.
 */
export function coherenceViolations(chapters: readonly CoherenceChapter[]): ItineraryViolation[] {
  const violations: ItineraryViolation[] = [];

  const chapterIds = new Set<string>();
  for (const [i, chapter] of chapters.entries()) {
    if (chapterIds.has(chapter.id)) {
      violations.push({
        pointer: `/chapters/${i}/id`,
        message: `Hay más de un capítulo con el id "${chapter.id}".`,
      });
    }
    chapterIds.add(chapter.id);
  }

  const stopIds = new Set<string>();
  for (const [i, chapter] of chapters.entries()) {
    for (const [j, stop] of chapter.stops.entries()) {
      if (stopIds.has(stop.id)) {
        violations.push({
          pointer: `/chapters/${i}/stops/${j}/id`,
          message: `Hay más de una parada con el id "${stop.id}".`,
        });
      }
      stopIds.add(stop.id);
    }
  }

  let first = true;
  for (const [i, chapter] of chapters.entries()) {
    for (const [j, stop] of chapter.stops.entries()) {
      const at = `/chapters/${i}/stops/${j}`;
      const hasMode = stop.arrivalMode !== undefined && stop.arrivalMode !== null;
      if (first) {
        if (hasMode) {
          violations.push({
            pointer: `${at}/arrivalMode`,
            message: `La primera parada "${stop.id}" no puede tener llegada: no se llega desde ninguna parte.`,
          });
        }
        if ((stop.arrivalVia ?? []).length > 0) {
          violations.push({
            pointer: `${at}/arrivalVia`,
            message: `La primera parada "${stop.id}" no puede tener llegada, así que tampoco puntos de paso.`,
          });
        }
      } else if (!hasMode) {
        violations.push({
          pointer: `${at}/arrivalMode`,
          message: `La parada "${stop.id}" no tiene arrivalMode: todas menos la primera necesitan llegada.`,
        });
      }
      first = false;
    }
  }

  return violations;
}

/**
 * Valida el documento del itinerario y lo aplana: las paradas pasan a
 * `trip.stops` con su `chapterId` y cada capítulo toma los días de sus
 * paradas. Lanza `TripDataError` con un mensaje que nombra las entidades
 * implicadas.
 */
export function loadTrip(raw: unknown): Trip {
  const parsed = tripSchema.safeParse(raw);
  if (!parsed.success) fail(formatZodError(parsed.error));
  const { title, summary, startDate, chapters: parsedChapters } = parsed.data;

  const [violation] = coherenceViolations(parsedChapters);
  if (violation !== undefined) fail(violation.message);

  const stops: Stop[] = parsedChapters.flatMap((chapter) =>
    chapter.stops.map((stop) => ({ ...stop, chapterId: chapter.id })),
  );

  const chapters: Chapter[] = parsedChapters.map((chapter) => {
    const days = chapter.stops.flatMap((stop) => [stop.dayStart, stop.dayEnd ?? stop.dayStart]);
    return {
      id: chapter.id,
      title: chapter.title,
      subtitle: chapter.subtitle,
      color: chapter.color,
      dayStart: Math.min(...days),
      dayEnd: Math.max(...days),
    };
  });

  return { title, summary, startDate, chapters, stops };
}
