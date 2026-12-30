/**
 * El título del capítulo que se crea solo con la primera parada. Es el mismo
 * que pone la API al aceptar una propuesta en un viaje vacío (`ItineraryStops`).
 */
export const DEFAULT_CHAPTER_TITLE = 'Capítulo 1';

/** El viaje no está dividido en capítulos: solo tiene el que se crea solo, y nadie le ha puesto título. */
export function isUndivided(chapters: readonly { title: string; subtitle?: string | null | undefined }[]): boolean {
  const [only] = chapters;
  return chapters.length === 1 && only?.title === DEFAULT_CHAPTER_TITLE && (only.subtitle ?? '') === '';
}
