import { unknownOutcome } from '@/lib/itinerarySave';
import { parseProblem, problemMessage, problemType } from '@/lib/problem';

/** La copia previa de un viaje: la versión de antes de que la cambiara un asistente (ADR 0011). */
export type RestoreResult =
  | { kind: 'restored'; omittedPhotos: number }
  /** 412: otra versión del viaje desde que se leyó la nuestra. */
  | { kind: 'conflict' }
  /** Ya no hay copia: ha caducado. */
  | { kind: 'gone' }
  /** `unknown`: no se sabe si el servidor ha llegado a restaurar. */
  | { kind: 'failed'; message: string; unknown?: boolean };

export interface TripBackupApi {
  /** Cuándo se guardó la copia, `null` si no hay. Lanza si no se ha podido saber. */
  find: () => Promise<string | null>;
  restore: (version: string) => Promise<RestoreResult>;
}

export const RESTORE_UNKNOWN = 'No sabemos si se ha restaurado, porque el servidor no ha respondido. Comprueba la conexión y vuelve a intentarlo.';
export const RESTORE_UNSAVED = 'Antes hay que guardar tus cambios y no se ha podido, así que no se ha restaurado nada. Complétalos o deshazlos y vuelve a intentarlo.';
export const RESTORE_GONE = 'Ya no hay una versión anterior que restaurar. Puede que haya caducado.';
export const RESTORE_CHANGED = 'El viaje ya había cambiado, quizá por el intento anterior. Ahora ves la versión guardada: compruébala antes de volver a restaurar.';
export const RESTORE_UNLOADED = 'Se ha restaurado, pero no se ha podido cargar la versión. Comprueba la conexión y vuelve a intentarlo.';
const RESTORE_ERROR = 'No se ha podido restaurar. Inténtalo de nuevo.';

export function restoreResult({ status, data, error }: { status: number; data: { omittedPhotos: number } | undefined; error: unknown }): RestoreResult {
  if (data !== undefined) return { kind: 'restored', omittedPhotos: data.omittedPhotos };
  if (status === 412) return { kind: 'conflict' };
  const problem = parseProblem(error);
  if (status === 404 && problemType(error) === 'urn:tripmap:problem:backup-not-found') return { kind: 'gone' };
  if (unknownOutcome(status)) return { kind: 'failed', message: RESTORE_UNKNOWN, unknown: true };
  if (status === 403) return { kind: 'failed', message: 'No tienes permiso para editar este viaje.' };
  return { kind: 'failed', message: problemMessage(problem, RESTORE_ERROR) };
}

export function omittedPhotosText(count: number): string {
  return count === 1 ? '1 foto ya no existe y no se ha recuperado.' : `${count} fotos ya no existen y no se han recuperado.`;
}

// Es un instante: se cuenta en la hora de quien mira. Sin año, que la copia caduca a los 30 días.
const DAY = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit' });

/** «el 29 de diciembre a las 18:05»; con `now`, además «hoy» y «ayer». */
export function savedAtText(savedAt: string, now?: Date): string {
  const saved = new Date(savedAt);
  let day = `el ${DAY.format(saved)}`;
  if (now !== undefined) {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (saved.toDateString() === now.toDateString()) day = 'hoy';
    else if (saved.toDateString() === yesterday.toDateString()) day = 'ayer';
  }
  return `${day} a las ${TIME.format(saved)}`;
}
