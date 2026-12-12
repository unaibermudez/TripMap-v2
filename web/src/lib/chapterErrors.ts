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

const FIELDS = ['title', 'subtitle', 'color', 'stops'] as const;

function isField(field: string | null): field is (typeof FIELDS)[number] {
  return field !== null && (FIELDS as readonly string[]).includes(field);
}

export interface DraftErrors {
  byChapter: Record<string, ChapterErrors>;
  /** Errores sin capítulo, como «el viaje necesita al menos un capítulo». */
  trip: string[];
}

/**
 * Reparte por capítulo y campo los errores de validación del borrador y los del
 * servidor. Las paradas no se tratan aquí: un error de una parada se resume en
 * su capítulo para que no pase desapercibido hasta que haya formulario de paradas.
 */
export function chapterErrors(draft: Draft, serverErrors: readonly ServerError[]): DraftErrors {
  const result: DraftErrors = { byChapter: {}, trip: [] };
  const located = [
    ...validateDraft(draft).map((error) => ({ ...error, ...locateError(draft, error.pointer) })),
    ...serverErrors,
  ];
  for (const { chapterId, stopId, field, message } of located) {
    if (chapterId === null) {
      if (!result.trip.includes(message)) result.trip.push(message);
      continue;
    }
    const errors = (result.byChapter[chapterId] ??= {});
    const key = stopId === null && isField(field) ? field : 'general';
    errors[key] ??= message;
  }
  return result;
}
