import { useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useBlocker } from 'react-router';
import { endSignOut } from '@/lib/auth';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { visibleTripErrors } from '@/lib/saveAll';
import { locatedErrors } from '@/lib/chapterErrors';
import type { ErrorLocation } from '@/lib/editor';
import { hasUnsaved } from '@/lib/editorStore';
import { errorCountLabel, saveLabel, type ItineraryApi } from '@/lib/itinerarySave';
import type { TripApi } from '@/lib/tripSave';

/** Lleva la vista al formulario del primer error; la parada ya la ha abierto el store. */
function revealError(location: ErrorLocation | null): void {
  if (location === null) return;
  const id = location.stopId === null ? `chapter-${location.chapterId ?? ''}` : `stop-form-${location.stopId}`;
  const element = document.getElementById(id);
  element?.scrollIntoView({ block: 'center' });
  const field = element?.querySelector<HTMLElement>('[aria-invalid="true"]');
  field?.focus({ preventScroll: true });
}

/** El estado de guardado como chip de la cabecera; en móvil, un punto con el texto solo para lectores de pantalla. */
export function SaveStatus() {
  const dirty = useEditorStore(hasUnsaved);
  const status = useEditorStore((s) => s.saveStatus);
  const label = saveLabel(status, dirty);
  const tone = status === 'saving' || status === 'reloading' ? 'text-accent' : dirty ? 'text-warn' : 'text-ok';

  return (
    <span role="status" className={label === null ? 'sr-only' : `ml-3 inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm font-mono text-[11px] tracking-[0.06em] uppercase sm:border sm:border-current/40 sm:px-2 ${tone}`}>
      {label === null ? null : <span aria-hidden="true" className="size-2 rounded-full bg-current sm:size-1.5" />}
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
  );
}

/** Los errores del último intento de guardar: una franja bajo la cabecera, solo cuando hay algo que decir. */
export function SaveFeedback() {
  const store = useEditorStoreApi();
  const status = useEditorStore((s) => s.saveStatus);
  const message = useEditorStore((s) => s.saveMessage);
  const draft = useEditorStore((s) => s.draft);
  const serverErrors = useEditorStore((s) => s.serverErrors);
  const errorCount = useMemo(() => locatedErrors(draft, serverErrors).length, [draft, serverErrors]);
  const tripErrorCount = useEditorStore((s) => Object.keys(visibleTripErrors(s.tripValues, s.touched, s.tripRevealErrors, s.tripFields)).length);

  const showFirstError = () => {
    let location: ErrorLocation | null = null;
    // La parada tiene que estar abierta antes de buscar su formulario.
    flushSync(() => {
      location = store.getState().selectFirstError();
    });
    revealError(location);
  };

  const invalid = status === 'invalid' && errorCount > 0;
  const tripInvalid = status === 'invalid' && tripErrorCount > 0;
  const failed = status === 'failed' && message !== null;
  if (!invalid && !tripInvalid && !failed) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-hairline bg-plate px-4 py-2 sm:px-6">
      {invalid ? (
        <button type="button" className="cursor-pointer text-sm text-error underline" onClick={showFirstError}>
          {errorCountLabel(errorCount)}
        </button>
      ) : null}
      {tripInvalid ? <p className="text-sm text-error">Revisa los datos del viaje: {errorCountLabel(tripErrorCount)}.</p> : null}
      {invalid && message !== null ? <p className="text-sm text-error">{message}</p> : null}
      {failed ? (
        <p role="alert" className="text-sm text-error">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** El botón «Guardar» del itinerario y lo que pasa si el servidor lo rechaza por un conflicto. */
export function SaveControls({ api, tripApi }: { api: ItineraryApi; tripApi: TripApi }) {
  const store = useEditorStoreApi();
  const dirty = useEditorStore((s) => s.dirty);
  const unsaved = useEditorStore(hasUnsaved);
  const status = useEditorStore((s) => s.saveStatus);
  const message = useEditorStore((s) => s.saveMessage);
  const tripSaving = useEditorStore((s) => s.tripStatus === 'saving');
  const accepting = useEditorStore((s) => s.proposals.busyId !== null);
  const busy = status === 'saving' || status === 'reloading' || tripSaving || accepting;

  return (
    <>
      <Button size="sm" variant="primary" type="button" disabled={!unsaved || busy} onClick={() => void store.getState().saveAll(api, tripApi)}>
        {status === 'failed' && unsaved ? 'Reintentar' : 'Guardar'}
      </Button>
      {status === 'conflict' ? (
        <Dialog
          open
          alert
          size="sm"
          title="Alguien ha guardado otra versión"
          actions={
            <>
              <Button type="button" data-autofocus onClick={() => void store.getState().reloadSaved(api)}>
                Recargar la versión guardada
              </Button>
              {/* Sin cambios propios, sobrescribir enviaría la versión vieja sobre la nueva. */}
              {dirty ? (
                <Button variant="danger" type="button" onClick={() => void store.getState().overwrite(api)}>
                  Sobrescribir con mis cambios
                </Button>
              ) : null}
            </>
          }
        >
          <p>El itinerario ha cambiado desde que lo abriste, en otra pestaña o en otro dispositivo.</p>
          {dirty ? <p>Recargar descarta tus cambios; sobrescribir sustituye la versión guardada por la tuya.</p> : null}
          {message === null ? null : <p className="text-error">{message}</p>}
        </Dialog>
      ) : null}
    </>
  );
}

/** Avisa antes de salir del editor con cambios sin guardar: al navegar dentro de la app y al cerrar o recargar. */
export function LeaveGuard() {
  const dirty = useEditorStore(hasUnsaved);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  if (blocker.state !== 'blocked') return null;
  const stay = () => {
    endSignOut();
    blocker.reset();
  };
  return (
    <Dialog
      open
      alert
      size="sm"
      onClose={stay}
      title="Tienes cambios sin guardar"
      actions={
        <>
          <Button variant="primary" type="button" data-autofocus onClick={stay}>
            Seguir editando
          </Button>
          <Button variant="danger" type="button" onClick={() => blocker.proceed()}>
            Salir sin guardar
          </Button>
        </>
      }
    >
      <p>Si sales ahora, se pierden los cambios que no has guardado.</p>
    </Dialog>
  );
}
