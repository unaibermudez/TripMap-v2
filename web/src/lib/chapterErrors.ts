import { locateError, validateDraft, type Draft, type ErrorLocation } from '@/lib/editor';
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

/** Los errores del cliente y los del servidor, resueltos contra el borrador. */
export function locatedErrors(draft: Draft, serverErrors: readonly ServerError[]): ServerError[] {
  return [...validateDraft(draft).map((error) => ({ ...error, ...locateError(draft, error.pointer) })), ...serverErrors];
}

/**
 * El primer error en el orden del itinerario: por capítulo y, dentro de él,
 * primero los del propio capítulo y luego los de sus paradas. Los que no son
 * de ningún capítulo no se pueden señalar y se saltan.
 */
export function firstError(draft: Draft, errors: readonly ErrorLocation[]): ErrorLocation | null {
  const position = ({ chapterId, stopId }: ErrorLocation): [number, number] | null => {
    const chapterIndex = draft.chapters.findIndex((chapter) => chapter.id === chapterId);
    const chapter = draft.chapters[chapterIndex];
    if (chapter === undefined) return null;
    return [chapterIndex, stopId === null ? -1 : chapter.stops.findIndex((stop) => stop.id === stopId)];
  };
  let best: { error: ErrorLocation; at: [number, number] } | null = null;
  for (const error of errors) {
    const at = position(error);
    if (at === null) continue;
    if (best === null || at[0] < best.at[0] || (at[0] === best.at[0] && at[1] < best.at[1])) best = { error, at };
  }
  return best === null ? null : best.error;
}

/**
 * Reparte por capítulo, parada y campo los errores de validación del borrador y
 * los del servidor. Un error de parada sin campo propio va a su `general`; uno
 * cuya parada no se puede resolver, al `general` de su capítulo.
 */
export function chapterErrors(draft: Draft, serverErrors: readonly ServerError[]): DraftErrors {
  const result: DraftErrors = { byChapter: {}, byStop: {}, trip: [] };
  for (const { chapterId, stopId, field, message } of locatedErrors(draft, serverErrors)) {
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
