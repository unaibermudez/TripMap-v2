import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useBlocker } from 'react-router';
import { endSignOut } from '@/lib/auth';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import type { ErrorLocation } from '@/lib/editor';
import { hasUnsaved, saveState, type EditorStore } from '@/lib/editorStore';
import { saveLabel, splitSaveAction, type SaveState } from '@/lib/itinerarySave';
import { whenSlow } from '@/lib/whenSlow';

/** Lleva la vista al primer error. Los del título y las opciones del viaje van antes que los de la ruta, como en el panel. */
function revealFirstError(store: EditorStore): void {
  let location: ErrorLocation | null = null;
  // La parada tiene que estar abierta antes de buscar su formulario.
  flushSync(() => {
    location = store.getState().revealFirstError();
    // En el móvil las propuestas tapan la lista.
    if (document.getElementById('editor-panel')?.offsetParent === null) store.getState().closeProposals();
  });
  const field = document.querySelector<HTMLElement>('#editor-panel [aria-invalid="true"]') ?? errorForm(location);
  field?.scrollIntoView({ block: 'center' });
  field?.focus({ preventScroll: true });
}

function errorForm(location: ErrorLocation | null): HTMLElement | null {
  if (location === null) return document.querySelector<HTMLElement>('#add-stop input');
  return document.getElementById(location.stopId === null ? `chapter-${location.chapterId ?? ''}` : `stop-form-${location.stopId}`);
}

const TONES: Record<SaveState, string> = {
  saving: 'text-accent',
  reloading: 'text-accent',
  saved: 'text-ok',
  incomplete: 'text-warn',
  failed: 'text-error',
  conflict: 'text-error',
};

const CHIP = 'ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-sm sm:h-6 sm:border sm:border-current/40 sm:px-2 sm:font-mono sm:text-[11px] sm:tracking-[0.06em] sm:uppercase';
/** En el móvil va sin punto ni margen propio: el color ya dice el estado y el título necesita el sitio. */
const CHIP_BUTTON = 'relative h-11 min-w-11 cursor-pointer justify-center text-xs hover:border-current max-sm:ml-0';

/**
 * El guardado como chip de la cabecera; en móvil, un punto con el texto solo
 * para lectores de pantalla. Si hay algo que hacer es un botón, y en el móvil
 * se ve solo el verbo, para no comerse el título; el nombre es la frase entera.
 */
export function SaveStatus() {
  const store = useEditorStoreApi();
  const state = useEditorStore(saveState);
  const label = saveLabel(state);
  const [lead, verb] = splitSaveAction(label);
  const action = state === 'incomplete' ? () => revealFirstError(store) : state === 'failed' ? () => store.getState().retrySave() : null;

  return (
    <span role="status" aria-live="polite" className="inline-flex shrink-0">
      {action === null ? (
        <span className={`${CHIP} ${TONES[state]}`}>
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current sm:size-1.5" />
          <span className="sr-only sm:not-sr-only">{label}</span>
        </span>
      ) : (
        <button type="button" className={`${CHIP} ${CHIP_BUTTON} ${TONES[state]}`} onClick={action}>
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current max-sm:hidden" />
          <span>
            <span className="max-sm:sr-only">{lead}</span>
            <span className="max-sm:inline-block max-sm:first-letter:uppercase">{verb}</span>
          </span>
        </button>
      )}
    </span>
  );
}

/** Por qué no se está guardando: una franja bajo la cabecera, solo cuando hay algo que decir. */
export function SaveFeedback() {
  const message = useEditorStore((s) => (saveState(s) === 'failed' ? s.saveMessage : null));
  if (message === null) return null;
  return (
    <div className="border-b border-hairline bg-plate px-4 py-2 sm:px-6">
      <p role="alert" className="text-sm text-error">
        {message}
      </p>
    </div>
  );
}

/** Otra pestaña o persona ha guardado antes: no se guarda nada más hasta que se elige. */
export function ConflictDialog() {
  const store = useEditorStoreApi();
  const unsaved = useEditorStore(hasUnsaved);
  const conflict = useEditorStore((s) => s.saveStatus === 'conflict');
  const message = useEditorStore((s) => s.saveMessage);
  const maybeRestored = useEditorStore((s) => s.unsureRestoreVersion === s.version);
  if (!conflict) return null;
  return (
    <Dialog
      open
      alert
      size="sm"
      title="Alguien ha guardado otra versión"
      actions={
        <>
          <Button type="button" data-autofocus onClick={() => void store.getState().reloadSaved()}>
            Recargar la versión guardada
          </Button>
          {/* Sin cambios propios, sobrescribir enviaría la versión vieja sobre la nueva. */}
          {unsaved ? (
            <Button variant="danger" type="button" onClick={() => void store.getState().overwrite()}>
              Sobrescribir con mis cambios
            </Button>
          ) : null}
        </>
      }
    >
      <p>El viaje ha cambiado desde que lo abriste, en otra pestaña o en otro dispositivo.</p>
      {unsaved ? <p>Recargar descarta tus cambios; sobrescribir sustituye la versión guardada por la tuya.</p> : null}
      {maybeRestored ? <p className="text-error">Puede que la restauración que intentaste sí se hiciera. Recarga y compruébalo antes de sobrescribir nada.</p> : null}
      {message === null ? null : <p className="text-error">{message}</p>}
    </Dialog>
  );
}

/** Cuánto puede tardar el guardado al salir sin que se diga nada. */
const SLOW_MS = 1000;

/**
 * Al salir del editor se guarda lo pendiente y se sigue; solo pregunta si queda
 * algo que se perdería. Al cerrar o recargar la pestaña, avisa el navegador.
 */
export function LeaveGuard() {
  const store = useEditorStoreApi();
  const unsaved = useEditorStore(hasUnsaved);
  const [asking, setAsking] = useState(false);
  const [slow, setSlow] = useState(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => hasUnsaved(store.getState()) && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [unsaved]);

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let cancelled = false;
    const wasConflict = store.getState().saveStatus === 'conflict';
    void whenSlow(store.getState().flush(), SLOW_MS, () => {
      if (!cancelled) setSlow(true);
    }).then(() => {
      if (cancelled) return;
      const state = store.getState();
      if (!hasUnsaved(state)) blocker.proceed();
      else if (state.saveStatus === 'conflict' && !wasConflict) {
        // El aviso del conflicto ya pregunta qué hacer; se sale después de elegir.
        endSignOut();
        blocker.reset();
      } else setAsking(true);
    });
    return () => {
      cancelled = true;
      setAsking(false);
      setSlow(false);
    };
  }, [blocker, store]);

  if (blocker.state !== 'blocked' || !(asking || slow)) return null;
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
      title={asking ? 'Tienes cambios sin guardar' : 'Guardando tus cambios'}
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
      <p>
        {asking
          ? 'Hay algo a medias o que no se ha podido guardar. Si sales ahora, se pierde.'
          : 'Está tardando más de lo normal. Saldrás en cuanto termine.'}
      </p>
    </Dialog>
  );
}
