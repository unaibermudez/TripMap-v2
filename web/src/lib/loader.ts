import { z } from 'zod';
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

function findDuplicate(ids: readonly string[]): string | undefined {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) return id;
    seen.add(id);
  }
  return undefined;
}

/**
 * La primera parada no tiene llegada y todas las demás sí: es lo que la forma
 * anidada no puede garantizar por sí sola.
 */
function assertArrivals(stops: readonly Stop[]): void {
  for (const [index, stop] of stops.entries()) {
    if (index === 0) {
      if (stop.arrivalMode !== undefined || stop.arrivalVia.length > 0) {
        fail(`La primera parada "${stop.id}" no puede tener llegada: no se llega desde ninguna parte.`);
      }
    } else if (stop.arrivalMode === undefined) {
      fail(`La parada "${stop.id}" no tiene arrivalMode: todas menos la primera necesitan llegada.`);
    }
  }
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
  const { title, startDate, chapters: parsedChapters } = parsed.data;

  const duplicateChapter = findDuplicate(parsedChapters.map((chapter) => chapter.id));
  if (duplicateChapter !== undefined) {
    fail(`Hay más de un capítulo con el id "${duplicateChapter}".`);
  }

  const stops: Stop[] = parsedChapters.flatMap((chapter) =>
    chapter.stops.map((stop) => ({ ...stop, chapterId: chapter.id })),
  );
  const duplicateStop = findDuplicate(stops.map((stop) => stop.id));
  if (duplicateStop !== undefined) fail(`Hay más de una parada con el id "${duplicateStop}".`);

  assertArrivals(stops);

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

  return { title, startDate, chapters, stops };
}
