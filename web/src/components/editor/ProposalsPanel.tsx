import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { proposalsApi } from '@/api/stopProposals';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Dialog } from '@/components/Dialog';
import { Field } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { Notice } from '@/components/Notice';
import { SkeletonList } from '@/components/Skeleton';
import { useNarrowScreen } from '@/components/editor/useNarrowScreen';
import { inputClass } from '@/lib/fieldClass';
import type { ItineraryApi } from '@/lib/itinerarySave';
import { acceptAllLabel, batchSummary, buildCorrection, emptyCorrection, pendingProposals, proposalCard, type CorrectionForm, type ProposalCard } from '@/lib/stopProposals';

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
  const saving = useEditorStore((s) => s.saveStatus === 'saving' || s.proposals.busyId !== null);
  const bulk = useEditorStore((s) => s.proposals.bulk);
  const blocked = useEditorStore((s) => s.dirty || s.saveStatus === 'saving' || s.saveStatus === 'reloading' || s.tripStatus === 'saving');
  const busy = useEditorStore((s) => s.proposals.busyId !== null || s.proposals.bulk !== null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useMemo(() => pendingProposals(batch), [batch]);
  const moved = useEditorStore((s) => s.proposals.moved);
  const actions = store.getState();
  const narrow = useNarrowScreen();
  const tab = useEditorStore((s) => s.mobileTab);
  // En móvil es una pestaña: ocupa el área y, si no es la activa, se oculta sin desmontarse.
  const mobile = narrow ? `max-sm:absolute max-sm:inset-0 max-sm:w-full ${tab === 'proposals' ? '' : 'max-sm:invisible'}` : '';

  // Mientras se genera, se lee el lote: la siguiente espera empieza al terminar la anterior petición, así que no se
  // solapan. El sondeo acaba al cambiar el estado (listo o fallido) o al desmontar.
  useEffect(() => {
    if (status !== 'pending') return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      await store.getState().refreshProposals(api);
      if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
    };
    timer = setTimeout(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [status, api, store]);

  return (
    <aside
      aria-label="Propuestas"
      {...(narrow ? { role: 'tabpanel', 'aria-labelledby': 'editor-tab-proposals' } : {})}
      className={`${mobile} thin-scroll flex min-h-0 flex-col overflow-y-auto border-hairline bg-basalt max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-10 max-lg:w-[26rem] max-lg:max-w-full max-lg:border-l lg:w-[26rem] lg:shrink-0 lg:border-l`}
    >
      <div className="flex flex-col gap-1.5 border-b border-hairline px-5 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <h2 ref={heading} tabIndex={-1} className="font-serif text-2xl text-title outline-none">
            Propuestas
          </h2>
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
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={busy || blocked} onClick={() => void actions.acceptAllProposals(api)}>
              {bulk === 'accept' ? 'Añadiendo…' : acceptAllLabel(pending.length)}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmDiscard(true)}>
              {bulk === 'discard' ? 'Descartando…' : 'Descartar todas'}
            </Button>
          </div>
        ) : null}
        {pending.length > 0 ? (
          <ul className="flex flex-col gap-3" aria-label="Propuestas por revisar">
            {pending.map((proposal) => (
              <ProposalItem key={proposal.id} card={proposalCard(proposal, moved[proposal.id])} api={api} />
            ))}
          </ul>
        ) : null}
        {status === 'ready' && pending.length > 0 && batch !== null && batchSummary(batch) !== '' ? (
          <p className="text-[13px] text-secondary">{batchSummary(batch)}</p>
        ) : null}
      </div>

      <Dialog
        open={confirmDiscard}
        alert
        size="sm"
        title="¿Descartar todas las propuestas?"
        description={`Se descartarán las ${pending.length} propuestas por revisar. Las fotos no se borran, pero tendrás que volver a analizar el viaje para que vuelvan a salir.`}
        onClose={() => setConfirmDiscard(false)}
        actions={
          <>
            <Button type="button" data-autofocus onClick={() => setConfirmDiscard(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                setConfirmDiscard(false);
                void actions.discardAllProposals(api).then(() => heading.current?.focus());
              }}
            >
              Sí, descartar todas
            </Button>
          </>
        }
      />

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
  const bulkRunning = useEditorStore((s) => s.proposals.bulk !== null);
  const errors = useEditorStore((s) => s.proposals.errors[card.id]);
  const blocked = useEditorStore((s) => s.dirty || s.saveStatus === 'saving' || s.saveStatus === 'reloading' || s.tripStatus === 'saving');
  const busy = busyId === card.id;
  const disabled = busyId !== null || bulkRunning;
  const chapters = useEditorStore((s) => s.draft.chapters);
  const [form, setForm] = useState<CorrectionForm | null>(null);
  const chapterId = useId();
  const chapterError = errors?.fields.chapterId;
  const focused = useEditorStore((s) => s.proposals.focusedId === card.id);
  const article = useRef<HTMLElement>(null);
  // Un clic en su círculo del mapa la enfoca: se lleva la tarjeta a la vista si el panel la tenía fuera.
  useEffect(() => {
    if (focused) article.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);
  const patch = (change: Partial<CorrectionForm>) => setForm((current) => (current === null ? current : { ...current, ...change }));
  return (
    <li>
      <article
        ref={article}
        aria-label={card.name}
        aria-busy={busy}
        aria-current={focused ? 'true' : undefined}
        onClick={() => store.getState().focusProposal(card.id)}
        className={`flex flex-col gap-3 rounded-lg border bg-raised p-3 ${focused ? 'border-[#8ecbff] shadow-[0_0_0_1px_#8ecbff]' : 'border-line'}`}
      >
        <div className="flex gap-3">
          <div className="relative size-16 shrink-0 overflow-hidden rounded-sm border border-hairline bg-plate">
            <img src={card.thumb} alt="" loading="lazy" className="size-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-medium text-title">{card.name}</h3>
            <p className="mt-1 font-mono text-[11px] leading-relaxed text-secondary">
              {card.when === '' ? null : <>{card.when}<br /></>}
              {card.photoCount} fotos · {card.where}{card.moved ? ' · movido en el mapa' : ''}
            </p>
          </div>
        </div>
        {card.limitNotice === null ? null : <Notice tone="warn">{card.limitNotice}</Notice>}
        {form === null ? null : (
          <div className="flex flex-col gap-1">
            <Field label="Nombre" value={form.name} error={errors?.fields.name} onChange={(event) => patch({ name: event.target.value })} />
            <Field label="País" placeholder="Código de dos letras, como IS" maxLength={2} value={form.country} error={errors?.fields.country} onChange={(event) => patch({ country: event.target.value.toUpperCase() })} />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={chapterId} className="text-sm text-secondary-strong">
                Capítulo
              </label>
              <select
                id={chapterId}
                className={inputClass}
                value={form.chapterId}
                aria-invalid={chapterError === undefined ? undefined : true}
                aria-describedby={chapterError === undefined ? undefined : `${chapterId}-error`}
                onChange={(event) => patch({ chapterId: event.target.value })}
              >
                <option value="">El último capítulo</option>
                {chapters.map((chapter) => (
                  <option key={chapter.id} value={chapter.id}>
                    {chapter.title}
                  </option>
                ))}
              </select>
              <p id={`${chapterId}-error`} className="text-sm text-error">
                {chapterError}
              </p>
            </div>
            <div className="flex gap-3">
              <Field label="Primer día" inputMode="numeric" placeholder="Automático" value={form.dayStart} error={errors?.fields.dayStart} onChange={(event) => patch({ dayStart: event.target.value.replace(/\D/g, '') })} />
              <Field label="Último día" inputMode="numeric" placeholder="Automático" value={form.dayEnd} error={errors?.fields.dayEnd} onChange={(event) => patch({ dayEnd: event.target.value.replace(/\D/g, '') })} />
            </div>
          </div>
        )}
        {form === null && errors?.fields.country !== undefined ? (
          <Notice tone="error">{`${errors.fields.country} Pulsa «Corregir» para indicar el país.`}</Notice>
        ) : null}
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
            onClick={() => void store.getState().acceptProposal(api, card.id, form === null ? undefined : buildCorrection(form, card.nameValue, card.countryValue))}
          >
            {busy ? 'Añadiendo…' : 'Aceptar'}
          </Button>
          <Button
            variant="ghost"
            aria-expanded={form !== null}
            disabled={disabled}
            aria-label={`${form === null ? 'Corregir' : 'Cancelar la corrección de'} ${card.name}`}
            onClick={() => setForm(form === null ? emptyCorrection(card.nameValue, card.countryValue) : null)}
          >
            {form === null ? 'Corregir' : 'Cancelar'}
          </Button>
          <Button variant="ghost" disabled={disabled} aria-label={`Descartar ${card.name}`} onClick={() => void store.getState().discardProposal(api, card.id)}>
            Descartar
          </Button>
        </div>
      </article>
    </li>
  );
}
