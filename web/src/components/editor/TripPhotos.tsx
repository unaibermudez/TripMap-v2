import { useState } from 'react';
import { uploadPhoto } from '@/api/photos';
import { Button } from '@/components/Button';
import { VerifyNotice } from '@/components/EmailVerification';
import { fileProblem, PHOTO_TYPES, uploadedSentence } from '@/lib/photos';

/**
 * Subir las fotos del viaje, sin parada todavía, y pedir que se analicen. Las que no
 * entren en ninguna propuesta ni parada las borra el barrido de la API pasado un día.
 */
export function TripPhotos({ tripId, analyzeLabel, onAnalyze }: { tripId: string; analyzeLabel: string; onAnalyze: () => void }) {
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const [unverified, setUnverified] = useState(false);

  async function upload(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files ?? []);
    const failed: string[] = [];
    setUnverified(false);
    setProblems([]);
    for (const [index, file] of files.entries()) {
      const problem = fileProblem(file);
      if (problem !== null) {
        failed.push(problem);
        continue;
      }
      setUploading(`Subiendo ${index + 1} de ${files.length}…`);
      const result = await uploadPhoto(tripId, file);
      if (result.ok) {
        setUploaded((count) => count + 1);
      } else if (result.unverified === true) {
        // El resto de fotos fallaría igual: se para y se explica una sola vez.
        setUnverified(true);
        break;
      } else {
        failed.push(result.message);
      }
    }
    setUploading(null);
    setProblems(failed);
    input.value = '';
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <label className="flex min-h-16 cursor-pointer items-center justify-center rounded-sm border border-dashed border-line font-semibold text-accent hover:bg-raised has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-accent">
        {uploading !== null ? 'Subiendo…' : uploaded === 0 ? 'Subir fotos' : 'Subir más fotos'}
        <input
          type="file"
          multiple
          accept={PHOTO_TYPES.join(',')}
          disabled={uploading !== null}
          className="sr-only"
          onChange={(e) => void upload(e.currentTarget)}
        />
      </label>
      <p role="status" className="text-sm text-body empty:hidden">
        {uploading ?? (uploaded === 0 ? '' : uploadedSentence(uploaded))}
      </p>
      {unverified ? <VerifyNotice title="Verifica tu correo para subir fotos" /> : null}
      {problems.length === 0 ? null : (
        <ul role="alert" className="text-sm text-error">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <div>
        <Button variant="secondary" disabled={uploading !== null} onClick={onAnalyze}>
          {analyzeLabel}
        </Button>
      </div>
    </div>
  );
}
