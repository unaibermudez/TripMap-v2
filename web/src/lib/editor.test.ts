import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  addChapter,
  adoptSaved,
  addStop,
  fromDocument,
  locateError,
  moveChapter,
  moveStop,
  moveStopToChapter,
  joinChapter,
  removeStop,
  reorderStops,
  slugify,
  splitChapter,
  toInput,
  updateChapter,
  updateStop,
  validateDraft,
  type Draft,
  type DraftStop,
  type IdGenerator,
  type ItineraryDocument,
} from '@/lib/editor';

function stop(id: string, extra: Partial<DraftStop> = {}): DraftStop {
  return {
    id,
    slug: id,
    name: id.toUpperCase(),
    title: id.toUpperCase(),
    country: 'IS',
    coords: [-20, 64],
    dayStart: 1,
    dayEnd: null,
    body: '',
    arrivalMode: 'car',
    arrivalVia: [],
    photos: [],
    ...extra,
  };
}

/** Dos capítulos: "norte" con a y b, "sur" con c y d. La a no tiene llegada. */
function document(): ItineraryDocument {
  return {
    chapters: [
      {
        id: 'norte',
        title: 'Norte',
        subtitle: null,
        color: '#c2410c',
        stops: [stop('a', { arrivalMode: null }), stop('b', { dayStart: 2, dayEnd: 3 })],
      },
      { id: 'sur', title: 'Sur', subtitle: 'Costa', color: '#0f766e', stops: [stop('c', { arrivalMode: 'bus' }), stop('d')] },
    ],
  };
}

function ids(draft: Draft): string[][] {
  return draft.chapters.map((chapter) => chapter.stops.map((s) => s.id));
}

function sequence(...values: string[]): IdGenerator {
  let i = 0;
  return () => values[i++] ?? `id-${i}`;
}

function stopById(draft: Draft, id: string): DraftStop | undefined {
  return draft.chapters.flatMap((chapter) => chapter.stops).find((s) => s.id === id);
}

describe('fromDocument y toInput', () => {
  it('ida y vuelta conserva el documento y los ids', () => {
    const doc = document();
    expect(toInput(fromDocument(doc))).toEqual(doc);
  });

  it('un capítulo nuevo se envía sin id', () => {
    const draft = addChapter(fromDocument(document()), sequence('local'));
    const input = toInput(draft);
    expect(draft.chapters[2]?.id).toBe('local');
    expect(input.chapters[2]).not.toHaveProperty('id');
    expect(input.chapters[0]?.id).toBe('norte');
  });

  it('las paradas nuevas reciben un slug único a partir del nombre', () => {
    let draft = fromDocument(document());
    draft = addStop(draft, 'sur', sequence('e'));
    draft = updateStop(draft, 'e', { name: 'Jökulsárlón' });
    draft = addStop(draft, 'sur', sequence('f'));
    draft = updateStop(draft, 'f', { name: 'Jökulsárlón' });
    draft = addStop(draft, 'sur', sequence('g'));
    draft = updateStop(draft, 'g', { name: 'A' });
    const slugs = toInput(draft).chapters[1]?.stops.map((s) => s.slug);
    expect(slugs).toEqual(['c', 'd', 'jokulsarlon', 'jokulsarlon-2', 'a-2']);
  });

  it('no muta el borrador', () => {
    const draft = fromDocument(document());
    const before = structuredClone(draft);
    toInput(draft);
    moveStop(draft, 'a', 'down');
    updateChapter(draft, 'norte', { title: 'X' });
    expect(draft).toEqual(before);
  });
});

describe('adoptSaved', () => {
  /** Lo que respondería el servidor a `toInput(sent)`: ids nuevos para los capítulos sin id. */
  function savedFor(sent: Draft): ItineraryDocument {
    const input = toInput(sent);
    return { chapters: input.chapters.map(({ id, ...chapter }, i) => ({ ...chapter, subtitle: chapter.subtitle ?? null, id: id ?? `srv-${i}` })) };
  }

  it('da a lo editado en vuelo los ids de los capítulos nuevos y los slugs de las paradas nuevas', () => {
    const sent = addStop(addChapter(fromDocument(document()), sequence('local')), 'local', sequence('e'));
    const sentWithName = updateStop(sent, 'e', { name: 'Vík' });
    const current = addStop(updateStop(sentWithName, 'e', { name: 'Otro nombre' }), 'local', sequence('f'));

    const adopted = adoptSaved(current, sentWithName, savedFor(sentWithName));
    expect(adopted.chapters.map((c) => [c.id, c.isNew])).toEqual([
      ['norte', false],
      ['sur', false],
      ['srv-2', false],
    ]);
    // El nombre editado en vuelo se queda; el slug es el que guardó el servidor.
    expect(stopById(adopted, 'e')).toMatchObject({ name: 'Otro nombre', slug: 'vik' });
    // La parada creada en vuelo sigue sin slug: lo recibirá al guardarse.
    expect(stopById(adopted, 'f')?.slug).toBe('');
  });

  it('no toca los capítulos nuevos que no se enviaron ni los borrados en vuelo', () => {
    const sent = fromDocument(document());
    const current = joinChapter(addChapter(sent, sequence('n1')), 'sur');
    const adopted = adoptSaved(current, sent, savedFor(sent));
    expect(adopted.chapters.map((c) => [c.id, c.isNew])).toEqual([
      ['norte', false],
      ['n1', true],
    ]);
  });
});

describe('slugify', () => {
  it('quita acentos, espacios y signos', () => {
    expect(slugify('  Þingvellir, día 2! ')).toBe('ingvellir-dia-2');
    expect(slugify('Vík í Mýrdal')).toBe('vik-i-myrdal');
  });

  it('sin nada aprovechable da "parada" y nunca pasa de 100', () => {
    expect(slugify('¿?')).toBe('parada');
    expect(slugify('a'.repeat(150))).toHaveLength(100);
  });
});

describe('capítulos', () => {
  it('añade uno vacío al final, con color', () => {
    const draft = addChapter(fromDocument(document()), sequence('nuevo'));
    expect(draft.chapters[2]).toMatchObject({ id: 'nuevo', isNew: true, title: '', subtitle: null, stops: [] });
    expect(draft.chapters[2]?.color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('quita la división sin perder paradas, y reordena', () => {
    const draft = fromDocument(document());
    expect(ids(joinChapter(draft, 'norte'))).toEqual([['a', 'b', 'c', 'd']]);
    expect(joinChapter(draft, 'norte').chapters[0]?.id).toBe('sur');
    expect(ids(joinChapter(draft, 'sur'))).toEqual([['a', 'b', 'c', 'd']]);
    expect(joinChapter(draft, 'sur').chapters[0]?.id).toBe('norte');
    const one = joinChapter(draft, 'sur');
    expect(joinChapter(one, 'norte')).toBe(one);
    expect(moveChapter(draft, 'sur', 'up').chapters.map((c) => c.id)).toEqual(['sur', 'norte']);
  });

  it('mover más allá del borde o un id desconocido devuelve el mismo borrador', () => {
    const draft = fromDocument(document());
    expect(moveChapter(draft, 'norte', 'up')).toBe(draft);
    expect(moveChapter(draft, 'sur', 'down')).toBe(draft);
    expect(joinChapter(draft, 'x')).toBe(draft);
    expect(updateChapter(draft, 'x', { title: 'X' })).toBe(draft);
  });

  it('parte un capítulo por una parada', () => {
    const draft = fromDocument(document());
    const split = splitChapter(draft, 'b', sequence('n'));
    expect(ids(split)).toEqual([['a'], ['b'], ['c', 'd']]);
    expect(split.chapters[1]).toMatchObject({ id: 'n', isNew: true, title: 'Capítulo 3' });
    expect(validateDraft(split)).toEqual([]);
    expect(splitChapter(draft, 'c')).toBe(draft);
    expect(splitChapter(draft, 'x')).toBe(draft);
  });

  it('edita sus campos', () => {
    const draft = updateChapter(fromDocument(document()), 'sur', { title: 'Sur y este', subtitle: null });
    expect(draft.chapters[1]).toMatchObject({ title: 'Sur y este', subtitle: null, color: '#0f766e' });
  });

  it('al reordenar, la nueva primera parada pierde la llegada y la antigua se queda sin modo', () => {
    const draft = moveChapter(fromDocument(document()), 'sur', 'up');
    expect(stopById(draft, 'c')).toMatchObject({ arrivalMode: null, arrivalVia: [] });
    expect(stopById(draft, 'a')?.arrivalMode).toBeNull();
    expect(validateDraft(draft).map((e) => e.pointer)).toEqual(['/chapters/1/stops/0/arrivalMode']);
  });
});

describe('paradas', () => {
  it('añade al final del capítulo heredando país, día y modo de la anterior', () => {
    const draft = addStop(fromDocument(document()), 'norte', sequence('e'));
    expect(ids(draft)).toEqual([['a', 'b', 'e'], ['c', 'd']]);
    expect(stopById(draft, 'e')).toMatchObject({
      slug: '',
      name: '',
      country: 'IS',
      coords: [],
      dayStart: 3,
      dayEnd: null,
      arrivalMode: 'car',
    });
  });

  it('la primera parada del viaje se añade sin llegada', () => {
    let draft: Draft = { chapters: [] };
    draft = addChapter(draft, sequence('c1'));
    draft = addStop(draft, 'c1', sequence('s1'));
    expect(stopById(draft, 's1')).toMatchObject({ arrivalMode: null, dayStart: 1, country: '' });
  });

  it('una parada recién añadida no es válida hasta que tiene nombre, título y coordenadas', () => {
    const draft = addStop(fromDocument(document()), 'sur', sequence('e'));
    expect(validateDraft(draft).map((e) => e.pointer).sort()).toEqual([
      '/chapters/1/stops/2/coords',
      '/chapters/1/stops/2/name',
      '/chapters/1/stops/2/title',
    ]);
    const filled = updateStop(draft, 'e', { name: 'Vik', title: 'Playa', coords: [-19, 63.4] });
    expect(validateDraft(filled)).toEqual([]);
  });

  it('borra', () => {
    expect(ids(removeStop(fromDocument(document()), 'b'))).toEqual([['a'], ['c', 'd']]);
  });

  it('borrar la primera pasa la llegada fuera de la siguiente', () => {
    const draft = removeStop(fromDocument(document()), 'a');
    expect(stopById(draft, 'b')).toMatchObject({ arrivalMode: null, arrivalVia: [] });
  });

  it('sube y baja dentro de su capítulo, sin cruzar el borde', () => {
    const draft = fromDocument(document());
    expect(ids(moveStop(draft, 'd', 'up'))).toEqual([['a', 'b'], ['d', 'c']]);
    expect(ids(moveStop(draft, 'a', 'down'))).toEqual([['b', 'a'], ['c', 'd']]);
    expect(moveStop(draft, 'b', 'down')).toBe(draft);
    expect(moveStop(draft, 'c', 'up')).toBe(draft);
  });

  it('al reordenar, los días no van hacia atrás y la que era primera hereda la llegada', () => {
    const draft = fromDocument(document());
    const up = moveStop(draft, 'b', 'up');
    expect(stopById(up, 'b')).toMatchObject({ dayStart: 1, dayEnd: 2, arrivalMode: null });
    expect(stopById(up, 'a')?.arrivalMode).toBe('car');
    expect(stopById(moveStop(draft, 'a', 'down'), 'a')).toMatchObject({ dayStart: 2, arrivalMode: 'car' });
  });

  it('cambia de capítulo entrando por el lado más cercano', () => {
    const draft = fromDocument(document());
    expect(ids(moveStopToChapter(draft, 'c', 'norte'))).toEqual([['a', 'b', 'c'], ['d']]);
    expect(ids(moveStopToChapter(draft, 'b', 'sur'))).toEqual([['a'], ['b', 'c', 'd']]);
    expect(moveStopToChapter(draft, 'b', 'norte')).toBe(draft);
    expect(moveStopToChapter(draft, 'b', 'x')).toBe(draft);
  });

  it('las listas vacías dicen qué falta, sin el mensaje genérico de Zod', () => {
    const empty = addStop(addChapter({ chapters: [] }, sequence('c1')), 'c1', sequence('s1'));
    const messages = new Map(validateDraft(empty).map((e) => [e.pointer, e.message]));
    expect(messages.get('/chapters/0/stops/0/coords')).toBe('Coloca la parada: búscala o haz clic en el mapa.');
    expect(validateDraft({ chapters: [] })).toContainEqual({ pointer: '/chapters', message: 'Añade al menos una parada.' });
    const noStops = moveStopToChapter(moveStopToChapter(fromDocument(document()), 'c', 'norte'), 'd', 'norte');
    expect(validateDraft(noStops)).toContainEqual({ pointer: '/chapters/1/stops', message: 'Añade al menos una parada a este capítulo.' });
  });

  it('dejar un capítulo sin paradas es un error de validación', () => {
    const draft = moveStopToChapter(moveStopToChapter(fromDocument(document()), 'c', 'norte'), 'd', 'norte');
    expect(validateDraft(draft).map((e) => e.pointer)).toEqual(['/chapters/1/stops']);
  });

  it('edita sus campos', () => {
    const draft = updateStop(fromDocument(document()), 'c', { dayStart: 4, arrivalMode: 'boat' });
    expect(stopById(draft, 'c')).toMatchObject({ dayStart: 4, arrivalMode: 'boat', name: 'C' });
  });

  it('la primera parada no admite llegada aunque se edite', () => {
    const draft = updateStop(fromDocument(document()), 'a', { arrivalMode: 'plane' });
    expect(stopById(draft, 'a')?.arrivalMode).toBeNull();
  });
});

describe('validateDraft', () => {
  it('acepta el documento de ejemplo', () => {
    expect(validateDraft(fromDocument(document()))).toEqual([]);
  });

  it('devuelve todos los errores a la vez, con mensaje', () => {
    let draft = fromDocument(document());
    draft = updateChapter(draft, 'norte', { color: 'rojo' });
    draft = updateStop(draft, 'b', { dayStart: 5, dayEnd: 2 });
    draft = updateStop(draft, 'd', { arrivalMode: null });
    const errors = validateDraft(draft);
    expect(errors.map((e) => e.pointer).sort()).toEqual([
      '/chapters/0/color',
      '/chapters/0/stops/1/dayEnd',
      '/chapters/1/stops/1/arrivalMode',
    ]);
    for (const error of errors) expect(error.message).not.toBe('');
  });

  it('un itinerario sin capítulos', () => {
    expect(validateDraft({ chapters: [] }).map((e) => e.pointer)).toEqual(['/chapters']);
  });
});

describe('locateError', () => {
  const draft = fromDocument(document());

  it('resuelve parada y campo', () => {
    expect(locateError(draft, '/chapters/1/stops/0/coords/1')).toEqual({ chapterId: 'sur', stopId: 'c', field: 'coords' });
  });

  it('resuelve capítulo y campo', () => {
    expect(locateError(draft, '/chapters/0/color')).toEqual({ chapterId: 'norte', stopId: null, field: 'color' });
    expect(locateError(draft, '/chapters/1/stops')).toEqual({ chapterId: 'sur', stopId: null, field: 'stops' });
  });

  it('el itinerario entero o un índice que no existe', () => {
    expect(locateError(draft, '/chapters')).toEqual({ chapterId: null, stopId: null, field: 'chapters' });
    expect(locateError(draft, '/chapters/7/stops/0/name')).toEqual({ chapterId: null, stopId: null, field: 'name' });
  });
});

/**
 * Los mismos casos que recorren JUnit y `contractFixtures.test.ts`: el editor
 * tiene que dar exactamente los punteros que da el servidor, salvo en las
 * reglas que solo comprueba él.
 */
describe('validateDraft con contract-fixtures/itinerary', () => {
  const root = fileURLToPath(new URL('../../../contract-fixtures/itinerary/', import.meta.url));

  interface Fixture {
    serverOnly?: boolean;
    parseError?: boolean;
    expected?: { pointer: string }[];
    document: ItineraryDocument;
  }

  function fixtures(kind: 'valid' | 'invalid'): [string, Fixture][] {
    return readdirSync(`${root}${kind}`)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => [file, JSON.parse(readFileSync(`${root}${kind}/${file}`, 'utf8')) as Fixture]);
  }

  // Los fixtures omiten lo ausente; el contrato lo devuelve como `null`.
  function withNulls(doc: ItineraryDocument): ItineraryDocument {
    return {
      chapters: doc.chapters.map((chapter) => ({
        ...chapter,
        subtitle: chapter.subtitle ?? null,
        stops: chapter.stops.map((s) => ({
          ...s,
          dayEnd: s.dayEnd ?? null,
          arrivalMode: s.arrivalMode ?? null,
          arrivalVia: s.arrivalVia ?? [],
          photos: s.photos.map((photo) => ({
            ...photo,
            caption: photo.caption ?? null,
            date: photo.date ?? null,
            focus: photo.focus ?? null,
          })),
        })),
      })),
    };
  }

  function pointers(fixture: Fixture): string[] {
    return [...new Set(validateDraft(fromDocument(withNulls(fixture.document))).map((e) => e.pointer))].sort();
  }

  for (const [name, fixture] of fixtures('valid')) {
    if (fixture.serverOnly) continue;
    it(`válido: ${name}`, () => {
      expect(pointers(fixture)).toEqual([]);
    });
  }

  for (const [name, fixture] of fixtures('invalid')) {
    if (fixture.serverOnly) continue;
    it(`inválido: ${name}`, () => {
      if (fixture.parseError) {
        expect(pointers(fixture)).not.toEqual([]);
        return;
      }
      expect(pointers(fixture)).toEqual((fixture.expected ?? []).map((e) => e.pointer).sort());
    });
  }
});

describe('reorderStops', () => {
  it('mueve las paradas y deja los días en su posición', () => {
    const draft = fromDocument(document());
    const next = reorderStops(draft, [
      { chapterId: 'norte', stopIds: ['a', 'b'] },
      { chapterId: 'sur', stopIds: ['d', 'c'] },
    ]);
    expect(ids(next)).toEqual([['a', 'b'], ['d', 'c']]);
    expect(next.chapters[1]?.stops.map((s) => s.arrivalMode)).toEqual(['car', 'bus']);
  });

  it('cada parada hereda los días del hueco al que va', () => {
    const base = fromDocument({
      chapters: [
        {
          id: 'x',
          title: 'X',
          subtitle: null,
          color: '#c2410c',
          stops: [stop('a', { arrivalMode: null }), stop('b', { dayStart: 2 }), stop('c', { dayStart: 3, dayEnd: 5 })],
        },
      ],
    });
    const next = reorderStops(base, [{ chapterId: 'x', stopIds: ['a', 'c', 'b'] }]);
    expect(next.chapters[0]?.stops.map((s) => [s.id, s.dayStart, s.dayEnd])).toEqual([
      ['a', 1, null],
      ['c', 2, null],
      ['b', 3, 5],
    ]);
    expect(validateDraft(next)).toEqual([]);
  });

  it('si el orden no cuadra con las paradas, no cambia nada', () => {
    const draft = fromDocument(document());
    expect(reorderStops(draft, [{ chapterId: 'sur', stopIds: ['c', 'zzz'] }])).toBe(draft);
    expect(reorderStops(draft, [{ chapterId: 'sur', stopIds: ['c', 'c'] }])).toBe(draft);
    expect(reorderStops(draft, [{ chapterId: 'sur', stopIds: ['c'] }])).toBe(draft);
    expect(reorderStops(draft, [{ chapterId: 'sur', stopIds: ['c', 'd'] }])).toBe(draft);
  });
});
