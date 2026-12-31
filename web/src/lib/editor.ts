import { z } from '@/lib/zod';
import type { components } from '@/api/schema';
import { coherenceViolations, type ItineraryViolation } from '@/lib/loader';
import { tripSchema } from '@/lib/schema';

export type ItineraryDocument = components['schemas']['ItineraryDocument'];
export type ItineraryInput = components['schemas']['ItineraryInput'];
type ChapterDoc = components['schemas']['ChapterDoc'];
type StopDoc = components['schemas']['StopDoc'];

/** Una parada del borrador: la misma forma que la del contrato. `slug` vacío en las nuevas. */
export type DraftStop = StopDoc;

/**
 * Un capítulo del borrador. Siempre tiene id, para que la interfaz lo pueda
 * identificar, pero el de un capítulo nuevo es local: `isNew` hace que se
 * envíe sin id y el servidor le asigne uno (si se enviara, respondería
 * `chapter-not-found`).
 */
export interface DraftChapter extends Omit<ChapterDoc, 'stops'> {
  isNew: boolean;
  /** El id con el que nació aquí, si el servidor le ha dado otro: ver `chapterKey`. */
  localId?: string;
  stops: DraftStop[];
}

export interface Draft {
  chapters: DraftChapter[];
}

/** La `key` de React de un capítulo: no cambia al guardarlo, o su formulario se remontaría y perdería el foco. */
export function chapterKey(chapter: DraftChapter): string {
  return chapter.localId ?? chapter.id;
}

export type IdGenerator = () => string;

export const randomId: IdGenerator = () => crypto.randomUUID();

export type Direction = 'up' | 'down';

export type ChapterPatch = Partial<Pick<DraftChapter, 'title' | 'subtitle' | 'color'>>;

export type StopPatch = Partial<Omit<DraftStop, 'id'>>;

export type EditorError = ItineraryViolation;

const CHAPTER_COLORS = ['#c2410c', '#0f766e', '#1d4ed8', '#7c3aed', '#be123c', '#4d7c0f'] as const;

const MAX_SLUG = 100;

export function fromDocument(doc: ItineraryDocument): Draft {
  return { chapters: doc.chapters.map((chapter) => ({ ...chapter, isNew: false })) };
}

/**
 * Tras leer el documento actual del servidor: los capítulos del borrador que
 * ya no existen allí pasan a `isNew`, para que el PUT los cree sin id en vez de
 * fallar con `chapter-not-found`. Las paradas no hacen falta: el servidor solo
 * rechaza ids de paradas de otro viaje, no los desconocidos.
 */
export function markMissingChaptersNew(draft: Draft, current: ItineraryDocument): Draft {
  const known = new Set(current.chapters.map((chapter) => chapter.id));
  if (draft.chapters.every((chapter) => chapter.isNew || known.has(chapter.id))) return draft;
  return { chapters: draft.chapters.map((chapter) => (chapter.isNew || known.has(chapter.id) ? chapter : { ...chapter, isNew: true })) };
}

/** El cuerpo del PUT. Las paradas nuevas reciben aquí su slug, a partir del nombre. */
export function toInput(draft: Draft): ItineraryInput {
  const taken = new Set(allStops(draft).map((stop) => stop.slug).filter((slug) => slug !== ''));
  return {
    chapters: draft.chapters.map(({ isNew, id, localId: _local, ...chapter }) => ({
      ...(isNew ? {} : { id }),
      ...chapter,
      stops: chapter.stops.map((stop) => {
        if (stop.slug !== '') return stop;
        const slug = uniqueSlug(slugify(stop.name), taken);
        taken.add(slug);
        return { ...stop, slug };
      }),
    })),
  };
}

/** Minúsculas, números y guiones simples: el formato que exige el servidor. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'parada' : slug;
}

function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_SLUG - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function allStops(draft: Draft): DraftStop[] {
  return draft.chapters.flatMap((chapter) => chapter.stops);
}

/**
 * La primera parada del viaje no tiene llegada. Se impone tras cada operación
 * para que reordenar no deje un error imposible de corregir desde su
 * formulario; la que deja de ser primera se queda sin modo y la validación lo
 * pide.
 */
export function normalized(draft: Draft): Draft {
  const index = draft.chapters.findIndex((chapter) => chapter.stops.length > 0);
  const chapter = draft.chapters[index];
  const first = chapter?.stops[0];
  if (chapter === undefined || first === undefined) return draft;
  if (first.arrivalMode === null && first.arrivalVia.length === 0) return draft;
  const stops = [{ ...first, arrivalMode: null, arrivalVia: [] }, ...chapter.stops.slice(1)];
  return { chapters: draft.chapters.map((c, i) => (i === index ? { ...chapter, stops } : c)) };
}

function swap<T>(items: readonly T[], index: number, direction: Direction): T[] | null {
  const target = direction === 'up' ? index - 1 : index + 1;
  const a = items[index];
  const b = items[target];
  if (a === undefined || b === undefined) return null;
  const copy = [...items];
  copy[index] = b;
  copy[target] = a;
  return copy;
}

function mapChapter(draft: Draft, chapterId: string, fn: (chapter: DraftChapter) => DraftChapter): Draft {
  if (!draft.chapters.some((chapter) => chapter.id === chapterId)) return draft;
  return normalized({ chapters: draft.chapters.map((chapter) => (chapter.id === chapterId ? fn(chapter) : chapter)) });
}

function chapterOf(draft: Draft, stopId: string): DraftChapter | undefined {
  return draft.chapters.find((chapter) => chapter.stops.some((stop) => stop.id === stopId));
}

/** Añade un capítulo vacío al final; la validación pide su primera parada. */
export function addChapter(draft: Draft, newId: IdGenerator = randomId): Draft {
  const color = CHAPTER_COLORS[draft.chapters.length % CHAPTER_COLORS.length] ?? CHAPTER_COLORS[0];
  return {
    chapters: [...draft.chapters, { id: newId(), isNew: true, title: '', subtitle: null, color, stops: [] }],
  };
}

/** Quita la división: las paradas del capítulo pasan al anterior o, si es el primero, al siguiente. El único que queda no se puede quitar. */
export function joinChapter(draft: Draft, chapterId: string): Draft {
  const index = draft.chapters.findIndex((chapter) => chapter.id === chapterId);
  const chapter = draft.chapters[index];
  if (chapter === undefined || draft.chapters.length === 1) return draft;
  const target = index === 0 ? 1 : index - 1;
  return normalized({
    chapters: draft.chapters
      .map((other, i) => (i !== target ? other : { ...other, stops: index === 0 ? [...chapter.stops, ...other.stops] : [...other.stops, ...chapter.stops] }))
      .filter((other) => other.id !== chapterId),
  });
}

/** Parte el capítulo de la parada en dos: ella y las que la siguen pasan a uno nuevo. */
export function splitChapter(draft: Draft, stopId: string, newId: IdGenerator = randomId): Draft {
  const index = draft.chapters.findIndex((chapter) => chapter.stops.some((stop) => stop.id === stopId));
  const chapter = draft.chapters[index];
  const at = chapter?.stops.findIndex((stop) => stop.id === stopId) ?? 0;
  const added = addChapter(draft, newId).chapters.at(-1);
  if (chapter === undefined || added === undefined || at === 0) return draft;
  return {
    chapters: [
      ...draft.chapters.slice(0, index),
      { ...chapter, stops: chapter.stops.slice(0, at) },
      { ...added, title: `Capítulo ${draft.chapters.length + 1}`, stops: chapter.stops.slice(at) },
      ...draft.chapters.slice(index + 1),
    ],
  };
}

/** Un capítulo sin paradas no se puede guardar ni se ve en el editor. */
export function withoutEmptyChapters(draft: Draft): Draft {
  const chapters = draft.chapters.filter((chapter) => chapter.stops.length > 0);
  return chapters.length === draft.chapters.length ? draft : { chapters };
}

export function moveChapter(draft: Draft, chapterId: string, direction: Direction): Draft {
  const chapters = swap(draft.chapters, draft.chapters.findIndex((chapter) => chapter.id === chapterId), direction);
  return chapters === null ? draft : normalized({ chapters });
}

export function updateChapter(draft: Draft, chapterId: string, patch: ChapterPatch): Draft {
  return mapChapter(draft, chapterId, (chapter) => ({ ...chapter, ...patch }));
}

/**
 * Añade una parada al final del capítulo. Hereda de la parada anterior del
 * viaje el país, el día y el modo de llegada; las coordenadas van vacías para
 * que la validación obligue a elegirlas en vez de repetir las de otra parada.
 */
export function addStop(draft: Draft, chapterId: string, newId: IdGenerator = randomId): Draft {
  const index = draft.chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index === -1) return draft;
  const previous = draft.chapters.slice(0, index + 1).flatMap((chapter) => chapter.stops).at(-1);
  const stop: DraftStop = {
    id: newId(),
    slug: '',
    name: '',
    title: '',
    country: previous?.country ?? '',
    coords: [],
    dayStart: previous === undefined ? 1 : (previous.dayEnd ?? previous.dayStart),
    dayEnd: null,
    body: '',
    arrivalMode: previous === undefined ? null : (previous.arrivalMode ?? 'car'),
    arrivalVia: [],
    photos: [],
  };
  return mapChapter(draft, chapterId, (chapter) => ({ ...chapter, stops: [...chapter.stops, stop] }));
}

export function removeStop(draft: Draft, stopId: string): Draft {
  const chapter = chapterOf(draft, stopId);
  if (chapter === undefined) return draft;
  return mapChapter(draft, chapter.id, (c) => ({ ...c, stops: c.stops.filter((stop) => stop.id !== stopId) }));
}

/** Cambia el día en que empieza la parada sin cambiar cuántos dura. */
export function onDay(stop: DraftStop, day: number): DraftStop {
  if (stop.dayStart === day) return stop;
  return { ...stop, dayStart: day, dayEnd: stop.dayEnd === null ? null : stop.dayEnd + day - stop.dayStart };
}

/** Tras cambiar de sitio, la parada toma el día de su vecina si con el suyo los días irían hacia atrás. */
function fitDay(draft: Draft, stopId: string): Draft {
  const stops = allStops(draft);
  const index = stops.findIndex((stop) => stop.id === stopId);
  const stop = stops[index];
  if (stop === undefined) return draft;
  const from = stops[index - 1]?.dayStart ?? 1;
  const to = stops[index + 1]?.dayStart ?? stop.dayStart;
  const day = stop.dayStart < from ? from : stop.dayStart > to ? Math.max(from, to) : stop.dayStart;
  return day === stop.dayStart ? draft : updateStop(draft, stopId, onDay(stop, day));
}

/**
 * La parada que deja de ser la primera del viaje no tenía llegada: toma la de
 * la que ocupa su puesto, para que reordenar no deje un campo por rellenar.
 */
export function keepArrival(before: Draft, after: Draft): Draft {
  const first = allStops(before)[0];
  const stops = allStops(after);
  const moved = stops.find((stop) => stop.id === first?.id);
  if (moved === undefined || moved.arrivalMode !== null || moved.id === stops[0]?.id) return after;
  const replaced = allStops(before).find((stop) => stop.id === stops[0]?.id);
  return updateStop(after, moved.id, { arrivalMode: replaced?.arrivalMode ?? 'car' });
}

/** Sube o baja la parada dentro de su capítulo; en el borde no hace nada (para eso, `moveStopToChapter`). */
export function moveStop(draft: Draft, stopId: string, direction: Direction): Draft {
  const chapter = chapterOf(draft, stopId);
  if (chapter === undefined) return draft;
  const stops = swap(chapter.stops, chapter.stops.findIndex((stop) => stop.id === stopId), direction);
  return stops === null ? draft : keepArrival(draft, fitDay(mapChapter(draft, chapter.id, (c) => ({ ...c, stops })), stopId));
}

/**
 * Pasa la parada a otro capítulo. Entra por el lado más cercano a donde
 * estaba (al final si el destino va antes, al principio si va después), así
 * que entre capítulos vecinos no cambia su orden en el viaje.
 */
export function moveStopToChapter(draft: Draft, stopId: string, chapterId: string): Draft {
  const from = draft.chapters.findIndex((chapter) => chapter.stops.some((stop) => stop.id === stopId));
  const to = draft.chapters.findIndex((chapter) => chapter.id === chapterId);
  const stop = draft.chapters[from]?.stops.find((s) => s.id === stopId);
  if (stop === undefined || to === -1 || from === to) return draft;
  const moved = normalized({
    chapters: draft.chapters.map((chapter, i) => {
      if (i === from) return { ...chapter, stops: chapter.stops.filter((s) => s.id !== stopId) };
      if (i === to) return { ...chapter, stops: to < from ? [...chapter.stops, stop] : [stop, ...chapter.stops] };
      return chapter;
    }),
  });
  return keepArrival(draft, fitDay(moved, stopId));
}

/**
 * Reordena las paradas de cada capítulo según `order` (ids de paradas). Los
 * días se quedan en su posición: la secuencia de `dayStart`/`dayEnd` del
 * capítulo no cambia y cada parada pasa a ocupar los días del hueco al que va.
 * Un capítulo cuyo orden no cuadra con sus paradas se deja como está.
 */
export function reorderStops(draft: Draft, order: readonly { chapterId: string; stopIds: readonly string[] }[]): Draft {
  const chapters = draft.chapters.map((chapter) => {
    const stopIds = order.find((entry) => entry.chapterId === chapter.id)?.stopIds;
    if (stopIds === undefined || stopIds.length !== chapter.stops.length) return chapter;
    const byId = new Map(chapter.stops.map((stop) => [stop.id, stop] as const));
    const moved = stopIds.map((id) => byId.get(id));
    if (new Set(stopIds).size !== stopIds.length || moved.some((stop) => stop === undefined)) return chapter;
    const stops = moved.flatMap((stop, i) => {
      const slot = chapter.stops[i];
      return stop === undefined || slot === undefined ? [] : [{ ...stop, dayStart: slot.dayStart, dayEnd: slot.dayEnd }];
    });
    return stops.every((stop, i) => stop.id === chapter.stops[i]?.id) ? chapter : { ...chapter, stops };
  });
  return chapters.every((chapter, i) => chapter === draft.chapters[i]) ? draft : normalized({ chapters });
}

export function updateStop(draft: Draft, stopId: string, patch: StopPatch): Draft {
  const chapter = chapterOf(draft, stopId);
  if (chapter === undefined) return draft;
  return mapChapter(draft, chapter.id, (c) => ({
    ...c,
    stops: c.stops.map((stop) => (stop.id === stopId ? { ...stop, ...patch } : stop)),
  }));
}

/** El documento tal como lo lee el esquema del cliente: los `null` del contrato son campos ausentes. */
function schemaInput(draft: Draft): unknown[] {
  const present = <T>(key: string, value: T | null) => (value === null ? {} : { [key]: value });
  return draft.chapters.map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    ...present('subtitle', chapter.subtitle),
    color: chapter.color,
    stops: chapter.stops.map(({ dayEnd, arrivalMode, photos, ...stop }) => ({
      ...stop,
      ...present('dayEnd', dayEnd),
      ...present('arrivalMode', arrivalMode),
      // Un documento mal formado puede no traer fotos: que lo diga el esquema.
      photos: Array.isArray(photos)
        ? photos.map(({ caption, date, focus, ...photo }) => ({
            ...photo,
            ...present('caption', caption),
            ...present('date', date),
            ...present('focus', focus),
          }))
        : photos,
    })),
  }));
}

const spanish = z.locales.es().localeError;

/**
 * Las listas vacías que el editor deja a medias tienen mensaje propio: el
 * genérico de Zod («se esperaba que arreglo tuviera >=1 elementos») no dice
 * qué hacer.
 */
function editorMessage(issue: z.core.$ZodIssue): string {
  if (issue.code === 'too_small' && issue.origin === 'array') {
    const field = issue.path.at(-1);
    if (field === 'coords') return 'Coloca la parada: búscala o haz clic en el mapa.';
    if (field === 'stops') return 'Añade al menos una parada a este capítulo.';
    if (issue.path.length === 0) return 'Añade al menos una parada.';
  }
  // Los del idioma de Zod vienen sin punto.
  return issue.message.endsWith('.') ? issue.message : `${issue.message}.`;
}

/**
 * Las reglas del cliente sobre el borrador, con los punteros del servidor
 * sobre `toInput(draft)`. Son las mismas que aplica el loader (esquema y
 * coherencia); las que solo comprueba el servidor (slugs, límites de tamaño)
 * no están.
 */
export function validateDraft(draft: Draft): EditorError[] {
  const chapters = schemaInput(draft);
  const parsed = tripSchema.shape.chapters.safeParse(chapters, { error: spanish });
  const schemaErrors = parsed.success
    ? []
    : parsed.error.issues.map((issue) => ({
        pointer: `/chapters${issue.path.map((segment) => `/${String(segment)}`).join('')}`,
        message: editorMessage(issue),
      }));
  return [...schemaErrors, ...coherenceViolations(draft.chapters)];
}

/** Dónde pintar un error: ids del capítulo y la parada y el primer segmento del campo. */
export interface ErrorLocation {
  chapterId: string | null;
  stopId: string | null;
  field: string | null;
}

/**
 * Resuelve un puntero sobre `toInput(draft)` contra el borrador. `/chapters/1/stops`
 * da el capítulo y el campo `stops`; `/chapters/0/stops/2/coords/1`, la parada y
 * `coords`; `/chapters`, solo el campo. Un índice que no existe deja el id a `null`.
 */
export function locateError(draft: Draft, pointer: string): ErrorLocation {
  const segments = pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  const [root, chapterIndex, chapterField, stopIndex, stopField] = segments;
  if (root !== 'chapters') return { chapterId: null, stopId: null, field: root ?? null };
  if (chapterIndex === undefined) return { chapterId: null, stopId: null, field: 'chapters' };
  const chapter = draft.chapters[Number(chapterIndex)];
  const chapterId = chapter?.id ?? null;
  if (chapterField !== 'stops' || stopIndex === undefined) {
    return { chapterId, stopId: null, field: chapterField ?? null };
  }
  const stopId = chapter?.stops[Number(stopIndex)]?.id ?? null;
  return { chapterId, stopId, field: stopField ?? null };
}

/**
 * Lo que el servidor asignó al guardar `sent` (los ids de los capítulos nuevos
 * y los slugs de las paradas nuevas), aplicado a `current`: el borrador que se
 * ha seguido editando mientras el PUT estaba en vuelo. Sin esto, el siguiente
 * guardado enviaría otra vez sin id esos capítulos y el servidor los
 * duplicaría.
 */
export function adoptSaved(current: Draft, sent: Draft, saved: ItineraryDocument): Draft {
  const chapterIds = new Map<string, string>();
  sent.chapters.forEach((chapter, i) => {
    const savedChapter = saved.chapters[i];
    if (chapter.isNew && savedChapter !== undefined) chapterIds.set(chapter.id, savedChapter.id);
  });
  const slugs = new Map(saved.chapters.flatMap((chapter) => chapter.stops.map((stop) => [stop.id, stop.slug] as const)));
  return {
    chapters: current.chapters.map((chapter) => {
      const id = chapterIds.get(chapter.id);
      return {
        ...chapter,
        ...(id === undefined ? {} : { id, isNew: false, localId: chapterKey(chapter) }),
        stops: chapter.stops.map((stop) => (stop.slug === '' ? { ...stop, slug: slugs.get(stop.id) ?? '' } : stop)),
      };
    }),
  };
}
