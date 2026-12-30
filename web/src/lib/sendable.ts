import {
  allStops,
  joinChapter,
  locateError,
  normalized,
  toInput,
  validateDraft,
  withoutEmptyChapters,
  type Draft,
  type DraftStop,
  type ErrorLocation,
} from '@/lib/editor';
import { DEFAULT_CHAPTER_TITLE } from '@/lib/defaultChapter';

/** Quitar una parada o un capítulo puede destapar otro error: se repasa un número acotado de veces. */
const MAX_PASSES = 4;

/** Dos borradores que se enviarían igual. */
export function sameContent(a: Draft, b: Draft): boolean {
  return a === b || JSON.stringify(toInput(a)) === JSON.stringify(toInput(b));
}

function located(draft: Draft): ErrorLocation[] {
  return validateDraft(draft).map((error) => locateError(draft, error.pointer));
}

/** Los campos señalados vuelven a su valor guardado. Los dos días van juntos: por separado podrían no cuadrar. */
function savedFields(stop: DraftStop, saved: DraftStop, fields: ReadonlySet<string | null>): DraftStop {
  const days = fields.has('dayStart') || fields.has('dayEnd');
  const kept = Object.entries(saved).filter(([field]) => fields.has(field) || (days && (field === 'dayStart' || field === 'dayEnd')));
  return { ...stop, ...Object.fromEntries(kept) };
}

/** Todas las paradas menos la primera tienen llegada, también cuando lo que falta por completar ha cambiado cuál es la primera. */
function withArrivals(draft: Draft, saved: ReadonlyMap<string, DraftStop>): Draft {
  const firstId = allStops(draft)[0]?.id;
  return normalized({
    chapters: draft.chapters.map((chapter) => ({
      ...chapter,
      stops: chapter.stops.map((stop) =>
        stop.arrivalMode !== null || stop.id === firstId ? stop : { ...stop, arrivalMode: saved.get(stop.id)?.arrivalMode ?? 'car' },
      ),
    })),
  });
}

function withoutErrors(draft: Draft, saved: Draft, errors: readonly ErrorLocation[]): Draft {
  const savedStops = new Map(allStops(saved).map((stop) => [stop.id, stop] as const));
  const byStop = new Map<string, Set<string | null>>();
  const byChapter = new Map<string, Set<string | null>>();
  for (const { chapterId, stopId, field } of errors) {
    const [target, id] = stopId === null ? [byChapter, chapterId] : [byStop, stopId];
    if (id !== null) target.set(id, (target.get(id) ?? new Set()).add(field));
  }

  let next: Draft = {
    chapters: draft.chapters.map((chapter) => ({
      ...chapter,
      stops: chapter.stops.flatMap((stop) => {
        const fields = byStop.get(stop.id);
        // La llegada que falta la pone `withArrivals`: no hay por qué dejar fuera la parada.
        if (fields === undefined || (fields.size === 1 && fields.has('arrivalMode') && stop.arrivalMode === null)) return [stop];
        const before = savedStops.get(stop.id);
        return before === undefined ? [] : [savedFields(stop, before, fields)];
      }),
    })),
  };

  for (const [id, fields] of byChapter) {
    if (!['title', 'subtitle', 'color'].some((field) => fields.has(field))) continue;
    const before = saved.chapters.find((chapter) => chapter.id === id);
    if (before === undefined && next.chapters.length > 1) {
      // Un capítulo nuevo a medias todavía no existe: sus paradas van con las de al lado.
      next = joinChapter(next, id);
      continue;
    }
    const values = before ?? { title: DEFAULT_CHAPTER_TITLE, subtitle: null };
    const kept = Object.fromEntries(Object.entries(values).filter(([field]) => field !== 'stops' && fields.has(field)));
    next = { chapters: next.chapters.map((chapter) => (chapter.id === id ? { ...chapter, ...kept } : chapter)) };
  }
  return withArrivals(withoutEmptyChapters(next), savedStops);
}

/**
 * Lo que se puede enviar del borrador. El PUT manda el itinerario entero, así
 * que lo que está a medias no puede ir y tampoco puede frenar al resto: un
 * campo no válido va con su último valor guardado y una parada nueva que aún
 * no es válida se queda fuera. `rejected` son los campos que ha rechazado el
 * servidor. `null` si no sale un itinerario válido.
 */
export function sendable(draft: Draft, saved: Draft, rejected: readonly ErrorLocation[] = []): Draft | null {
  let errors = [...located(draft), ...rejected];
  let candidate = draft;
  for (let pass = 0; pass < MAX_PASSES && errors.length > 0; pass++) {
    candidate = withoutErrors(candidate, saved, errors);
    errors = located(candidate);
  }
  return errors.length > 0 || candidate.chapters.length === 0 ? null : candidate;
}
