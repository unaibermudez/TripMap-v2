import { fromDocument, toInput, type Draft, type ItineraryDocument, type ItineraryInput } from '@/lib/editor';
import type { TripDetails, TripMeta, TripPatch } from '@/lib/tripPatch';

/** Algo enviado sin saber si el servidor lo ha guardado. */
export type Candidate = { kind: 'route'; input: ItineraryInput; sent: Draft } | { kind: 'trip'; patch: TripPatch };

const META = ['title', 'description', 'visibility', 'startDate'] as const;

/** Los campos de esos envíos, con su valor guardado aquí: hay que reenviarlos aunque se hayan deshecho. */
export function unconfirmedFields(candidates: readonly Candidate[], base: TripMeta): TripPatch {
  const sent = candidates.flatMap((candidate) => (candidate.kind === 'trip' ? Object.keys(candidate.patch) : []));
  return Object.fromEntries(META.filter((field) => sent.includes(field)).map((field) => [field, base[field]]));
}

/**
 * El envío que explica lo que hay ahora en el servidor: lo guardado aquí
 * (`base` y `saved`) más ese envío, y nada más. `undefined`, es de otro.
 */
export function confirmedBy(
  candidates: readonly Candidate[],
  server: { trip: TripDetails; document: ItineraryDocument },
  base: TripMeta | null,
  saved: Draft,
): Candidate | undefined {
  const route = toInput(fromDocument(server.document));
  return candidates.find((candidate) => {
    const expected: TripMeta | null = base === null ? null : { ...base, ...(candidate.kind === 'trip' ? (candidate.patch as Partial<TripMeta>) : {}) };
    const sameTrip = expected === null || META.every((field) => (expected[field] ?? null) === (server.trip[field] ?? null));
    const input = candidate.kind === 'route' ? candidate.input : toInput(saved);
    return sameTrip && canonical(withoutNewIds(route, input)) === canonical(input);
  });
}

/** Un capítulo que se envió sin id tiene ya el que le puso el servidor: no cuenta como diferencia. */
function withoutNewIds(server: ItineraryInput, sent: ItineraryInput): ItineraryInput {
  return {
    ...server,
    chapters: server.chapters.map((chapter, index) => {
      const other = sent.chapters[index];
      if (other === undefined || other.id !== undefined) return chapter;
      const { id: _assigned, ...rest } = chapter;
      return rest;
    }),
  };
}

/** El mismo JSON para lo mismo: sin contar el orden de las claves ni la diferencia entre faltar, `null` y lista vacía. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) => {
    if (part === null || typeof part !== 'object' || Array.isArray(part)) return part;
    return Object.fromEntries(
      Object.entries(part)
        .filter(([, field]) => field !== null && field !== undefined && !(Array.isArray(field) && field.length === 0))
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  });
}
