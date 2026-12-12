import { locateError, validateDraft, type Draft } from '@/lib/editor';
import type { ServerError } from '@/lib/editorStore';

/** Los mensajes de un capítulo, por campo. `general` recoge lo que no apunta a un campo del formulario. */
export interface ChapterErrors {
  title?: string;
  subtitle?: string;
  color?: string;
  stops?: string;
  general?: string;
}

/** Los mensajes de una parada, por campo. `general` recoge lo que no tiene campo propio (id, fotos). */
export interface StopErrors {
  name?: string;
  title?: string;
  country?: string;
  coords?: string;
  dayStart?: string;
  dayEnd?: string;
  arrivalMode?: string;
  arrivalVia?: string;
  body?: string;
  general?: string;
}

const CHAPTER_FIELDS = ['title', 'subtitle', 'color', 'stops'] as const;
const STOP_FIELDS = ['name', 'title', 'country', 'coords', 'dayStart', 'dayEnd', 'arrivalMode', 'arrivalVia', 'body'] as const;

function isOneOf<T extends string>(fields: readonly T[], field: string | null): field is T {
  return field !== null && (fields as readonly string[]).includes(field);
}

export interface DraftErrors {
  byChapter: Record<string, ChapterErrors>;
  byStop: Record<string, StopErrors>;
  /** Errores sin capítulo, como «el viaje necesita al menos un capítulo». */
  trip: string[];
}

/**
 * Reparte por capítulo, parada y campo los errores de validación del borrador y
 * los del servidor. Un error de parada sin campo propio va a su `general`; uno
 * cuya parada no se puede resolver, al `general` de su capítulo.
 */
export function chapterErrors(draft: Draft, serverErrors: readonly ServerError[]): DraftErrors {
  const result: DraftErrors = { byChapter: {}, byStop: {}, trip: [] };
  const located = [
    ...validateDraft(draft).map((error) => ({ ...error, ...locateError(draft, error.pointer) })),
    ...serverErrors,
  ];
  for (const { chapterId, stopId, field, message } of located) {
    if (chapterId === null) {
      if (!result.trip.includes(message)) result.trip.push(message);
      continue;
    }
    if (stopId !== null) {
      const errors = (result.byStop[stopId] ??= {});
      errors[isOneOf(STOP_FIELDS, field) ? field : 'general'] ??= message;
      continue;
    }
    const errors = (result.byChapter[chapterId] ??= {});
    errors[isOneOf(CHAPTER_FIELDS, field) ? field : 'general'] ??= message;
  }
  return result;
}
