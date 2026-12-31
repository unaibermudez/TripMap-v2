import { useId, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { uploadPhoto } from '@/api/photos';
import { VerifyNotice } from '@/components/EmailVerification';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { inputClass } from '@/lib/fieldClass';
import { addPhoto, fileProblem, MAX_PHOTOS_PER_STOP, movePhoto, PHOTO_TYPES, removePhoto, setCaption, thumbSrc } from '@/lib/photos';

/**
 * Las fotos de una parada: se suben una a una al elegirlas y quedan en el borrador, que se
 * guarda con el resto. Una quitada del borrador la borra el barrido de la API pasado un día.
 */
export function PhotosField({ stopId }: { stopId: string }) {
  const { id: tripId = '' } = useParams();
  const store = useEditorStoreApi();
  const photos = useEditorStore((s) => s.draft.chapters.flatMap((c) => c.stops).find((x) => x.id === stopId)?.photos ?? []);
  const [uploading, setUploading] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [unverified, setUnverified] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const uid = useId();
  const update = (next: typeof photos) => store.getState().updateStop(stopId, { photos: next });

  async function upload(files: File[]): Promise<void> {
    const failed: string[] = [];
    setUnverified(false);
    let current = photos;
    const finished = store.getState().startUpload();
    for (const file of files) {
      const problem = fileProblem(file) ?? (current.length >= MAX_PHOTOS_PER_STOP ? `Una parada admite como máximo ${MAX_PHOTOS_PER_STOP} fotos.` : null);
      if (problem !== null) {
        failed.push(problem);
        continue;
      }
      setUploading(file.name);
      const result = await uploadPhoto(tripId, file);
      if (result.ok) {
        // Tras cada subida se lee el borrador de nuevo: el usuario puede haber tocado otra cosa.
        current = addPhoto(store.getState().draft.chapters.flatMap((c) => c.stops).find((x) => x.id === stopId)?.photos ?? current, result.photo);
        update(current);
      } else if (result.unverified === true) {
        // El resto de fotos fallaría igual: se para y se explica una sola vez.
        setUnverified(true);
        break;
      } else {
        failed.push(result.message);
      }
    }
    finished();
    setUploading(null);
    setProblems(failed);
    if (input.current !== null) input.current.value = '';
  }

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">Fotos</legend>
      <ul className="flex flex-col gap-3 empty:hidden">
        {photos.map((photo, index) => (
          <li key={photo.src} className="flex items-start gap-3 rounded-sm border border-hairline p-2">
            <img src={thumbSrc(photo.src)} alt="" width={96} height={72} loading="lazy" className="h-[72px] w-24 shrink-0 rounded-sm bg-plate object-cover" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <label className="sr-only" htmlFor={`${uid}-caption-${index}`}>
                Pie de la foto {index + 1}
              </label>
              <input
                id={`${uid}-caption-${index}`}
                className={inputClass}
                placeholder="Pie de foto (opcional)"
                maxLength={500}
                value={photo.caption ?? ''}
                onChange={(e) => update(setCaption(photos, index, e.target.value))}
              />
              <div className="-ml-4 flex flex-wrap">
                <Button variant="ghost" type="button" disabled={index === 0} aria-label={`Subir la foto ${index + 1}`} onClick={() => update(movePhoto(photos, index, 'up'))}>
                  Subir
                </Button>
                <Button variant="ghost" type="button" disabled={index === photos.length - 1} aria-label={`Bajar la foto ${index + 1}`} onClick={() => update(movePhoto(photos, index, 'down'))}>
                  Bajar
                </Button>
                <Button variant="ghost" type="button" aria-label={`Quitar la foto ${index + 1}`} onClick={() => update(removePhoto(photos, index))}>
                  Quitar
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <label
          className={`flex cursor-pointer items-center justify-center rounded-sm border border-dashed border-line font-semibold text-accent hover:bg-raised has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-accent ${photos.length === 0 ? 'min-h-16' : 'min-h-11'}`}
        >
          {uploading === null ? (photos.length === 0 ? 'Añadir una foto' : 'Añadir más fotos') : 'Subiendo…'}
          <input
            ref={input}
            type="file"
            multiple
            accept={PHOTO_TYPES.join(',')}
            disabled={uploading !== null}
            className="sr-only"
            onChange={(e) => void upload(Array.from(e.target.files ?? []))}
          />
        </label>
        {uploading === null ? null : (
          <span role="status" className="text-sm text-body">
            {uploading}
          </span>
        )}
      </div>
      {unverified ? <VerifyNotice title="Verifica tu correo para subir fotos" /> : null}
      {problems.length === 0 ? null : (
        <ul role="alert" className="text-sm text-error">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
