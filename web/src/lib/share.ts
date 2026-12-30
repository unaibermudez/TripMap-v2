/** El enlace limpio de un viaje público o de una de sus paradas, sin arrastrar nada de la URL actual. */
export function shareUrl(origin: string, slug: string, stopId?: string): string {
  const url = `${origin}/t/${encodeURIComponent(slug)}`;
  return stopId === undefined ? url : `${url}?stop=${encodeURIComponent(stopId)}`;
}

/** El enlace limpio de un perfil público. */
export function profileUrl(origin: string, username: string): string {
  return `${origin}/u/${encodeURIComponent(username)}`;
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

export interface CopyTarget {
  clipboard?: { writeText: (text: string) => Promise<void>; write?: (items: ClipboardItem[]) => Promise<void> };
}

/** `nothing`: no había dirección que copiar; `manual`: la hay y no se ha podido copiar. */
export type CopyResult = { kind: 'copied' | 'manual'; url: string } | { kind: 'nothing' };

/**
 * Copia una dirección que todavía se está creando. Hay que llamarla en el propio
 * clic, sin esperar antes a nada: Safari rechaza la copia que llega después, salvo
 * que se le entregue en el momento un `ClipboardItem` con la promesa.
 */
export async function copyWhenReady(target: CopyTarget, pending: Promise<string | null>, Item = globalThis.ClipboardItem): Promise<CopyResult> {
  const { clipboard } = target;
  let written: Promise<boolean> | null = null;
  if (clipboard?.write !== undefined && Item !== undefined) {
    const blob = pending.then((url) => {
      if (url === null) throw new Error('Sin dirección');
      return new Blob([url], { type: 'text/plain' });
    });
    // Si el navegador rechaza la copia sin llegar a leerla, el rechazo no queda suelto.
    blob.catch(() => undefined);
    try {
      written = clipboard.write([new Item({ 'text/plain': blob })]).then(
        () => true,
        () => false,
      );
    } catch {
      written = null;
    }
  }
  const url = await pending;
  if (url === null) return { kind: 'nothing' };
  if (written !== null && (await written)) return { kind: 'copied', url };
  try {
    if (clipboard === undefined) return { kind: 'manual', url };
    await clipboard.writeText(url);
    return { kind: 'copied', url };
  } catch {
    return { kind: 'manual', url };
  }
}
