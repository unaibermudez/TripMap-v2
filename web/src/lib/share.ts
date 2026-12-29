/** El enlace limpio de un viaje público o de una de sus paradas, sin arrastrar nada de la URL actual. */
export function shareUrl(origin: string, slug: string, stopId?: string): string {
  const url = `${origin}/t/${encodeURIComponent(slug)}`;
  return stopId === undefined ? url : `${url}?stop=${encodeURIComponent(stopId)}`;
}

/** Lo que se usa de `navigator`, para poder testearlo sin él. */
export interface ShareTarget {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  clipboard?: { writeText: (text: string) => Promise<void> };
}

export type ShareResult = 'shared' | 'cancelled' | 'copied' | 'failed';

/** Abre el diálogo del sistema y, si no lo hay o no sirve, copia el enlace. */
export async function shareLink(target: ShareTarget, data: { title: string; url: string }): Promise<ShareResult> {
  if (typeof target.share === 'function' && (target.canShare === undefined || target.canShare(data))) {
    try {
      await target.share(data);
      return 'shared';
    } catch (error) {
      // Ni cerrar el diálogo del sistema ni tocar otra vez con él abierto (`InvalidStateError`) es un fallo.
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'InvalidStateError')) return 'cancelled';
    }
  }
  try {
    // Sin contexto seguro no hay `clipboard`: también cae aquí.
    if (target.clipboard === undefined) return 'failed';
    await target.clipboard.writeText(data.url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
