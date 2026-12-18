import { useEffect, useMemo, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useBlocker } from 'react-router';
import { endSignOut } from '@/lib/auth';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { buttonClass } from '@/components/SiteHeader';
import { locatedErrors } from '@/lib/chapterErrors';
import type { ErrorLocation } from '@/lib/editor';
import { errorCountLabel, saveLabel, type ItineraryApi } from '@/lib/itinerarySave';

interface DialogProps {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}

function Dialog({ title, children, actions }: DialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
      <div role="alertdialog" aria-modal="true" aria-labelledby="editor-dialog-title" className="plate flex max-w-md flex-col gap-4 p-5">
        <h2 id="editor-dialog-title" className="font-serif text-xl text-title">
          {title}
        </h2>
        <div className="flex flex-col gap-2 text-sm text-body">{children}</div>
        <div className="flex flex-wrap gap-3">{actions}</div>
      </div>
    </div>
  );
}

/** Lleva la vista al formulario del primer error; la parada ya la ha abierto el store. */
function revealError(location: ErrorLocation | null): void {
  if (location === null) return;
  const id = location.stopId === null ? `chapter-${location.chapterId ?? ''}` : `stop-form-${location.stopId}`;
  const element = document.getElementById(id);
  element?.scrollIntoView({ block: 'center' });
  const field = element?.querySelector<HTMLElement>('[aria-invalid="true"]');
  field?.focus({ preventScroll: true });
}

/** El botón «Guardar» del itinerario, su estado y lo que pasa si el servidor lo rechaza. */
export function SaveControls({ api }: { api: ItineraryApi }) {
  const store = useEditorStoreApi();
  const dirty = useEditorStore((s) => s.dirty);
  const status = useEditorStore((s) => s.saveStatus);
  const message = useEditorStore((s) => s.saveMessage);
  const draft = useEditorStore((s) => s.draft);
  const serverErrors = useEditorStore((s) => s.serverErrors);
  const errorCount = useMemo(() => locatedErrors(draft, serverErrors).length, [draft, serverErrors]);

  const tripSaving = useEditorStore((s) => s.tripStatus === 'saving');
  const busy = status === 'saving' || status === 'reloading' || tripSaving;
  const label = saveLabel(status, dirty);

  const showFirstError = () => {
    let location: ErrorLocation | null = null;
    // La parada tiene que estar abierta antes de buscar su formulario.
    flushSync(() => {
      location = store.getState().selectFirstError();
    });
    revealError(location);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm text-secondary">
        {label}
      </p>
      {status === 'invalid' && errorCount > 0 ? (
        <button type="button" className="text-sm text-red-300 underline" onClick={showFirstError}>
          {errorCountLabel(errorCount)}
        </button>
      ) : null}
      {status === 'invalid' && errorCount > 0 && message !== null ? <p className="text-sm text-red-300">{message}</p> : null}
      {status === 'failed' && message !== null ? (
        <p role="alert" className="text-sm text-red-300">
          {message}
        </p>
      ) : null}
      <button type="button" className={buttonClass} disabled={!dirty || busy} onClick={() => void store.getState().save(api)}>
        {status === 'failed' && dirty ? 'Reintentar' : 'Guardar'}
      </button>
      {status === 'conflict' ? (
        <Dialog
          title="Alguien ha guardado otra versión"
          actions={
            <>
              <button type="button" className={buttonClass} autoFocus onClick={() => void store.getState().reloadSaved(api)}>
                Recargar la versión guardada
              </button>
              <button type="button" className={buttonClass} onClick={() => void store.getState().overwrite(api)}>
                Sobrescribir con mis cambios
              </button>
            </>
          }
        >
          <p>El itinerario ha cambiado desde que lo abriste, en otra pestaña o en otro dispositivo.</p>
          <p>Recargar descarta tus cambios; sobrescribir sustituye la versión guardada por la tuya.</p>
          {message === null ? null : <p className="text-red-300">{message}</p>}
        </Dialog>
      ) : null}
    </div>
  );
}

/** Avisa antes de salir del editor con cambios sin guardar: al navegar dentro de la app y al cerrar o recargar. */
export function LeaveGuard() {
  const dirty = useEditorStore((s) => s.dirty);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  if (blocker.state !== 'blocked') return null;
  return (
    <Dialog
      title="Tienes cambios sin guardar"
      actions={
        <>
          <button
            type="button"
            className={buttonClass}
            autoFocus
            onClick={() => {
              endSignOut();
              blocker.reset();
            }}>
            Seguir editando
          </button>
          <button type="button" className={buttonClass} onClick={() => blocker.proceed()}>
            Salir sin guardar
          </button>
        </>
      }
    >
      <p>Si sales ahora, se pierden los cambios del itinerario que no has guardado.</p>
    </Dialog>
  );
}
