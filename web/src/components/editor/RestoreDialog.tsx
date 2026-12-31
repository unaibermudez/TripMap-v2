import { useEffect } from 'react';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { omittedPhotosText, savedAtText } from '@/lib/tripBackup';

/** Restaurar la versión anterior del viaje: la confirmación y lo que pase después. */
export function RestoreDialog() {
  const store = useEditorStoreApi();
  const restore = useEditorStore((s) => s.restore);
  const phase = restore?.phase;
  const uploading = useEditorStore((s) => s.uploads > 0);

  // Al cambiar los botones, el foco no puede quedarse en uno que ya no está.
  useEffect(() => {
    if (phase === 'stopped' || phase === 'unloaded' || phase === 'done') document.getElementById('restore-action')?.focus();
  }, [phase]);

  const omitted = restore?.omittedPhotos ?? 0;
  const open = restore !== null && !(phase === 'done' && omitted === 0);
  const busy = phase === 'busy';
  const close = () => void store.getState().closeRestore();
  const confirm = () => void store.getState().confirmRestore();
  const asking = phase === 'confirm' || busy || phase === 'failed';

  return (
    <>
      {/* Lo que se ha restaurado se ve en el editor; a un lector de pantalla hay que decírselo. */}
      <p role="status" className="sr-only">
        {phase === 'done' && omitted === 0 ? 'Versión restaurada.' : ''}
      </p>
      {restore === null || !open ? null : (
        <Dialog
          open
          alert
          sheet
          size="sm"
          // Ni a media petición ni restaurado sin leer se puede cerrar.
          {...(busy || phase === 'unloaded' ? {} : { onClose: close })}
          title={phase === 'done' || phase === 'unloaded' ? 'Versión restaurada' : '¿Volver a la versión anterior?'}
          description={
            asking
              ? `El viaje quedará como estaba ${savedAtText(restore.savedAt)}. Esa copia se guarda antes de que el asistente cambie el viaje, y también al restaurar.`
              : undefined
          }
          actions={
            asking ? (
              <>
                <Button type="button" data-autofocus aria-disabled={busy} onClick={close}>
                  Cancelar
                </Button>
                <Button variant="primary" type="button" aria-disabled={busy || uploading} onClick={confirm} className="aria-disabled:cursor-default aria-disabled:opacity-60">
                  {busy ? 'Restaurando…' : phase === 'failed' ? 'Reintentar' : 'Restaurar'}
                </Button>
              </>
            ) : (
              <Button id="restore-action" variant="primary" type="button" onClick={phase === 'unloaded' ? confirm : close}>
                {phase === 'unloaded' ? 'Cargar la versión restaurada' : phase === 'done' ? 'Entendido' : 'Cerrar'}
              </Button>
            )
          }
        >
          {asking ? (
            <>
              <p>Vuelven la ruta, el título, la descripción y la fecha de inicio. Se quitará lo cambiado después, también lo tuyo.</p>
              <p>Puedes deshacerlo restaurando otra vez, mientras el asistente no vuelva a cambiar el viaje.</p>
              {uploading ? <p role="status">Hay fotos subiéndose. Espera a que terminen para restaurar; si no, se perderían.</p> : null}
            </>
          ) : null}
          {phase === 'done' ? <p>{omittedPhotosText(omitted)}</p> : null}
          {restore.message === null ? null : (
            <p role="alert" className="text-error">
              {restore.message}
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}
