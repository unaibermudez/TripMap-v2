import { useEffect, useMemo } from 'react';
import { proposalsApi } from '@/api/stopProposals';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { Notice } from '@/components/Notice';
import { SkeletonList } from '@/components/Skeleton';
import type { ItineraryApi } from '@/lib/itinerarySave';
import { batchSummary, pendingProposals, proposalCard, type ProposalCard } from '@/lib/stopProposals';

const POLL_MS = 2000;

/** Abre o cierra el panel de propuestas; vive en la lista de capítulos y en el editor vacío. */
export function ProposalsToggle({ tripId }: { tripId: string }) {
  const store = useEditorStoreApi();
  const api = useMemo(() => proposalsApi(tripId), [tripId]);
  const open = useEditorStore((s) => s.proposals.open);
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-pressed={open}
      onClick={() => (open ? store.getState().closeProposals() : void store.getState().openProposals(api))}
    >
      Propuestas desde fotos
    </Button>
  );
}

/** El panel lateral: analiza las fotos del viaje y deja revisar cada parada propuesta antes de añadirla. */
export function ProposalsPanel({ tripId, itinerary }: { tripId: string; itinerary: ItineraryApi }) {
  const store = useEditorStoreApi();
  const api = useMemo(() => proposalsApi(tripId), [tripId]);
  const { status, batch, message, notice, conflict } = useEditorStore((s) => s.proposals);
  const dirty = useEditorStore((s) => s.dirty);
  const saving = useEditorStore((s) => s.saveStatus === 'saving');
  const pending = useMemo(() => pendingProposals(batch), [batch]);
  const actions = store.getState();

  // Mientras se genera, se lee el lote cada pocos segundos; el temporizador muere al cambiar el estado o desmontar.
  useEffect(() => {
    if (status !== 'pending') return;
    const timer = setInterval(() => void store.getState().refreshProposals(api), POLL_MS);
    return () => clearInterval(timer);
  }, [status, api, store]);

  return (
    <aside
      aria-label="Propuestas"
      className="thin-scroll flex min-h-0 flex-col overflow-y-auto border-hairline bg-basalt max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-10 max-lg:w-[26rem] max-lg:max-w-full max-lg:border-l lg:w-[26rem] lg:shrink-0 lg:border-l"
    >
      <div className="flex flex-col gap-1.5 border-b border-hairline px-5 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-2xl text-title">Propuestas</h2>
          <div className="flex items-center gap-2">
            {pending.length > 0 ? <Chip tone="accent">{`${pending.length} por revisar`}</Chip> : null}
            <Button size="sm" variant="ghost" aria-label="Cerrar propuestas" onClick={() => actions.closeProposals()}>
              <Icon name="close" />
            </Button>
          </div>
        </div>
        <p className="text-[13px] text-body">Agrupamos las fotos del viaje por lugar y hora. Revisa cada propuesta antes de añadirla.</p>
      </div>

      <div className="flex flex-col gap-3 px-4 py-3">
        {dirty ? (
          <div className="flex items-center gap-3 rounded-sm border border-warn/45 bg-warn/[0.06] px-3 py-2 text-[13px] text-title">
            <span className="flex-1">Hay cambios sin guardar. Guarda para poder aceptar.</span>
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => void actions.save(itinerary)}>
              Guardar ahora
            </Button>
          </div>
        ) : null}
        {notice === null ? null : <Notice tone="warn">{notice}</Notice>}

        {status === 'loading' ? <SkeletonList label="Cargando las propuestas…" /> : null}
        {status === 'none' ? (
          <Empty text="Todavía no has analizado las fotos de este viaje. Súbelas antes y busca las paradas en ellas.">
            <Button variant="secondary" onClick={() => void actions.requestProposals(api)}>
              Analizar las fotos
            </Button>
          </Empty>
        ) : null}
        {status === 'error' ? (
          <>
            <Notice tone="error">{message ?? 'No se han podido leer las propuestas.'}</Notice>
            <div>
              <Button variant="secondary" onClick={() => void actions.openProposals(api).then(() => actions.refreshProposals(api))}>
                Reintentar
              </Button>
            </div>
          </>
        ) : null}
        {status === 'failed' ? (
          <>
            <Notice tone="error">El análisis ha fallado. Se reintenta solo; también puedes volver a pedirlo.</Notice>
            <div>
              <Button variant="secondary" onClick={() => void actions.requestProposals(api)}>
                Volver a analizar
              </Button>
            </div>
          </>
        ) : null}
        {status === 'pending' ? <Notice tone="ok">Analizando las fotos… Puede tardar un minuto.</Notice> : null}
        {status === 'ready' && pending.length === 0 ? (
          <Empty text={`No hay propuestas por revisar. ${batch === null ? '' : batchSummary(batch)}`.trim()}>
            <Button variant="secondary" onClick={() => void actions.requestProposals(api)}>
              Volver a analizar
            </Button>
          </Empty>
        ) : null}

        {pending.length > 0 ? (
          <ul className="flex flex-col gap-3" aria-label="Propuestas por revisar">
            {pending.map((proposal) => (
              <ProposalItem key={proposal.id} card={proposalCard(proposal)} api={api} />
            ))}
          </ul>
        ) : null}
        {status === 'ready' && pending.length > 0 && batch !== null && batchSummary(batch) !== '' ? (
          <p className="text-[13px] text-secondary">{batchSummary(batch)}</p>
        ) : null}
      </div>

      <Dialog
        open={conflict}
        alert
        size="sm"
        title="El itinerario ha cambiado"
        actions={
          <Button data-autofocus onClick={() => void actions.reloadAfterProposalConflict(itinerary)}>
            Recargar el itinerario
          </Button>
        }
      >
        <p>Alguien ha guardado otra versión desde que lo abriste, así que la propuesta no se ha añadido.</p>
        <p>Recarga el itinerario guardado y vuelve a aceptarla.</p>
      </Dialog>
    </aside>
  );
}

function Empty({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line px-4 py-5">
      <p className="text-sm text-body">{text}</p>
      {children}
    </div>
  );
}

function ProposalItem({ card, api }: { card: ProposalCard; api: ReturnType<typeof proposalsApi> }) {
  const store = useEditorStoreApi();
  const busyId = useEditorStore((s) => s.proposals.busyId);
  const errors = useEditorStore((s) => s.proposals.errors[card.id]);
  const blocked = useEditorStore((s) => s.dirty || s.saveStatus === 'saving' || s.saveStatus === 'reloading' || s.tripStatus === 'saving');
  const busy = busyId === card.id;
  const disabled = busyId !== null;
  return (
    <li>
      <article aria-label={card.name} aria-busy={busy} className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-3">
        <div className="flex gap-3">
          <div className="relative size-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-plate">
            <img src={card.thumb} alt="" loading="lazy" className="size-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-medium text-title">{card.name}</h3>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-secondary">
              {card.when === '' ? null : <>{card.when}<br /></>}
              {card.photoCount} fotos · {card.where}
            </p>
          </div>
        </div>
        {card.limitNotice === null ? null : <Notice tone="warn">{card.limitNotice}</Notice>}
        {errors?.general.map((text) => (
          <Notice key={text} tone="error">
            {text}
          </Notice>
        ))}
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={disabled || blocked}
            aria-label={`Aceptar ${card.name}`}
            onClick={() => void store.getState().acceptProposal(api, card.id)}
          >
            {busy ? 'Añadiendo…' : 'Aceptar'}
          </Button>
          <Button variant="ghost" disabled={disabled} aria-label={`Descartar ${card.name}`} onClick={() => void store.getState().discardProposal(api, card.id)}>
            Descartar
          </Button>
        </div>
      </article>
    </li>
  );
}
