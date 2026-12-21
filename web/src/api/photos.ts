import { api } from '@/api/client';
import { isEmailNotVerified } from '@/lib/emailVerification';
import { parseProblem, problemMessage } from '@/lib/problem';

export type UploadResult = { ok: true; photo: { src: string; width: number; height: number } } | { ok: false; message: string; unverified?: true };

/** Sube una foto a un viaje. Los fallos de red no se propagan: son un mensaje. */
export async function uploadPhoto(tripId: string, file: File): Promise<UploadResult> {
  try {
    const { data, error, response } = await api.POST('/api/v1/trips/{id}/photos', {
      params: { path: { id: tripId } },
      body: { file: '' },
      // El multipart lo arma el navegador; el cuerpo tipado solo documenta el campo.
      bodySerializer: () => {
        const form = new FormData();
        form.append('file', file);
        return form;
      },
    });
    if (isEmailNotVerified(response.status, error)) return { ok: false, message: 'Verifica tu correo para subir fotos.', unverified: true };
    if (data?.src === undefined || data.width === undefined || data.height === undefined) {
      return { ok: false, message: problemMessage(parseProblem(error), `No se ha podido subir «${file.name}».`) };
    }
    return { ok: true, photo: { src: data.src, width: data.width, height: data.height } };
  } catch {
    return { ok: false, message: `No se ha podido subir «${file.name}»: sin conexión.` };
  }
}
