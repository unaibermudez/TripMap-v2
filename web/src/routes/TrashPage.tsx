import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { fetchTrash, purgeTrip, restoreTrip, type Trash, type TrashedTrip, type TrashResult } from '@/api/trash';
import { Button, ButtonLink } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { FormError } from '@/components/Field';
import { SessionOnly } from '@/components/SessionOnly';
import { PageShell } from '@/components/SiteHeader';
import { SkeletonList } from '@/components/Skeleton';
import { TripThumb } from '@/components/TripThumb';
import { restoredToast, TripToast, type Toast } from '@/components/TripToast';
import { emptyTrashText, neighborId, purgeLabel, retentionSummary, trashedMeta } from '@/lib/trash';
import { formatDate, thumbOf } from '@/lib/tripList';

interface RowProps {
  trip: TrashedTrip;
  busy: boolean;
  onRestore: (trip: TrashedTrip) => void;
  onPurge: (trip: TrashedTrip) => void;
}

function TrashRow({ trip, busy, onRestore, onPurge }: RowProps) {
  const left = purgeLabel(trip.purgeAt, new Date());
  return (
    <li className="flex flex-wrap items-start gap-3 border-b border-hairline px-3 py-3 last:border-b-0 sm:flex-nowrap sm:items-center sm:gap-5 sm:px-5 sm:py-4">
      <TripThumb thumb={thumbOf(trip)} className="h-14 w-[72px] sm:h-[88px] sm:w-[132px]" />
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-xl leading-tight break-words text-title sm:text-2xl">{trip.title}</h2>
        <p className={`mt-2 text-sm font-semibold ${left.urgent ? 'text-warn' : 'text-body'}`}>{left.text}</p>
        <p className="mt-1 font-mono text-xs text-muted">{trashedMeta(trip)}</p>
        <p className="font-mono text-xs text-muted">borrado el {formatDate(trip.deletedAt)}</p>
      </div>
      <div className="flex w-full shrink-0 gap-2 sm:w-auto [&>*]:flex-1">
        <Button data-restore={trip.id} disabled={busy} aria-label={`Recuperar ${trip.title}`} onClick={() => onRestore(trip)}>
          Recuperar
        </Button>
        <Button variant="danger" disabled={busy} aria-label={`Borrar para siempre ${trip.title}`} onClick={() => onPurge(trip)}>
          Borrar para siempre
        </Button>
      </div>
    </li>
  );
}

function EmptyTrash({ retentionDays }: { retentionDays: number }) {
  return (
    <section aria-labelledby="empty-trash" className="flex flex-col items-center rounded-lg border border-hairline bg-plate px-6 py-10 text-center sm:px-10 sm:py-12">
      <svg width="260" height="90" viewBox="0 0 260 90" fill="none" aria-hidden="true" className="max-w-full">
        <path d="M34 70c40 0 36-30 76-30s34 20 78 20 30-34 44-34" className="stroke-muted" strokeWidth="1.5" strokeDasharray="2 5" strokeLinecap="round" />
        <circle cx="34" cy="70" r="5" className="stroke-muted" strokeWidth="2" />
        <circle cx="232" cy="26" r="5" className="stroke-muted" strokeWidth="2" />
      </svg>
      <h2 id="empty-trash" className="mt-4 font-serif text-3xl leading-tight text-title">
        La papelera está vacía
      </h2>
      <p className="mt-2.5 mb-6 max-w-[440px] text-body">{emptyTrashText(retentionDays)}</p>
      <ButtonLink variant="secondary" size="lg" to="/mis-viajes">
        Volver a Mis viajes
      </ButtonLink>
    </section>
  );
}

function TrashList() {
  const [trash, setTrash] = useState<Trash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [purging, setPurging] = useState<TrashedTrip | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const data = await fetchTrash();
    if (data === null) setError('No se ha podido cargar la papelera.');
    else setTrash(data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Recuperar o borrar del todo: una petición cada vez, y después el foco a la fila de al lado. */
  async function act(trip: TrashedTrip, request: (id: string) => Promise<TrashResult>, restored: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    setToast(null);
    const next = neighborId(trash?.items ?? [], trip.id);
    const result = await request(trip.id);
    const gone = result.kind !== 'failed';
    if (gone) {
      setTrash((current) => (current === null ? null : { ...current, items: current.items.filter((item) => item.id !== trip.id) }));
      await load();
    }
    // Antes de mover el foco, el diálogo tiene que estar cerrado y los botones, habilitados.
    flushSync(() => {
      setBusy(false);
      setPurging(null);
      if (result.kind !== 'ok') setError(result.message);
      else if (restored) setToast(restoredToast(trip, false));
    });
    const target = gone ? next : trip.id;
    const button = target === null ? null : document.querySelector<HTMLElement>(`[data-restore="${target}"]`);
    (button ?? heading.current)?.focus();
  }

  return (
    <PageShell>
      <main className={`mx-auto flex max-w-[960px] flex-col gap-5 px-4 pt-6 sm:px-6 sm:pt-10 ${toast === null ? 'pb-16' : 'pb-40'}`}>
        <div>
          <Link to="/mis-viajes" className="inline-flex items-center gap-2 text-sm text-body no-underline hover:text-title hover:underline">
            <span aria-hidden="true">←</span>
            Mis viajes
          </Link>
          <h1 ref={heading} tabIndex={-1} className="mt-2 font-serif text-3xl leading-tight font-medium text-title outline-none sm:text-[44px]">
            Papelera
          </h1>
          {trash === null ? null : <p className="mt-2 text-sm text-body sm:text-[15px]">{retentionSummary(trash.retentionDays)}</p>}
        </div>
        <Dialog
          open={purging !== null}
          onClose={() => setPurging(null)}
          alert
          size="sm"
          title="¿Borrarlo para siempre?"
          description={purging === null ? undefined : `«${purging.title}» se borrará ahora, con todas sus paradas. No hay vuelta atrás: después no podrás recuperarlo.`}
          actions={
            <>
              <Button onClick={() => setPurging(null)} data-autofocus>
                Cancelar
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => purging !== null && void act(purging, purgeTrip, false)}>
                Borrar para siempre
              </Button>
            </>
          }
        />
        <FormError message={error} />
        {trash === null ? (
          error === null ? <SkeletonList label="Cargando…" /> : null
        ) : trash.items.length === 0 ? (
          <EmptyTrash retentionDays={trash.retentionDays} />
        ) : (
          <ul className="rounded-lg border border-hairline bg-plate">
            {trash.items.map((trip) => (
              <TrashRow key={trip.id} trip={trip} busy={busy} onRestore={(item) => void act(item, restoreTrip, true)} onPurge={setPurging} />
            ))}
          </ul>
        )}
        <TripToast toast={toast} onExpire={() => setToast(null)} />
      </main>
    </PageShell>
  );
}

export function TrashPage() {
  return (
    <SessionOnly>
      <TrashList />
    </SessionOnly>
  );
}
