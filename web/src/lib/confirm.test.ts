import { describe, expect, it } from 'vitest';
import { confirmedBy, unconfirmedFields, type Candidate } from '@/lib/confirm';
import { fromDocument, toInput } from '@/lib/editor';
import { DOC, savedFrom, TRIP } from '@/lib/editorStore.fixtures';

const saved = fromDocument(DOC);
const renamed = { ...saved, chapters: saved.chapters.map((chapter) => ({ ...chapter, title: 'Otro' })) };
const route: Candidate = { kind: 'route', input: toInput(renamed), sent: renamed };
const title: Candidate = { kind: 'trip', patch: { title: 'Fiordos' } };

describe('confirmedBy', () => {
  it('reconoce la ruta que se envió, aunque el servidor ponga ids a los capítulos nuevos', () => {
    const added = renamed.chapters.slice(0, 1).map((chapter) => ({ ...chapter, id: 'local', isNew: true, title: 'Nuevo', stops: [] }));
    const extra = { ...renamed, chapters: [...renamed.chapters, ...added] };
    const input = toInput(extra);
    const server = { trip: TRIP, document: savedFrom(input) };
    expect(confirmedBy([{ kind: 'route', input, sent: extra }], server, TRIP, saved)).toBeDefined();
  });

  it('reconoce los datos que se enviaron', () => {
    expect(confirmedBy([title], { trip: { ...TRIP, title: 'Fiordos' }, document: DOC }, TRIP, saved)).toBe(title);
  });

  it('cualquier otra diferencia es de otro', () => {
    expect(confirmedBy([route, title], { trip: { ...TRIP, title: 'Ajeno' }, document: DOC }, TRIP, saved)).toBeUndefined();
    expect(confirmedBy([title], { trip: { ...TRIP, title: 'Fiordos' }, document: savedFrom(toInput(renamed)) }, TRIP, saved)).toBeUndefined();
  });
});

describe('unconfirmedFields', () => {
  it('devuelve lo enviado con el valor guardado, para reenviarlo', () => {
    expect(unconfirmedFields([route, title], TRIP)).toEqual({ title: TRIP.title });
  });
});
