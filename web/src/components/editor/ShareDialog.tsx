import { useEffect, useId, useMemo, useState } from 'react';
import { shareLinksApi } from '@/api/shareLinks';
import { VerifyNotice } from '@/components/EmailVerification';
import { FormError } from '@/components/Field';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { Notice } from '@/components/Notice';
import { inputClass } from '@/lib/fieldClass';
import { copyWhenReady, shareUrl as publicUrl } from '@/lib/share';
import {
  EXPIRY_OPTIONS,
  UNKNOWN_AUDIENCE,
  VISIBILITY_OPTIONS,
  audienceSentence,
  createLinkKeeper,
  linkDetail,
  linksNotice,
  linkTitle,
  reopeningNotice,
  shareUrl,
  statusLabel,
  type KeptLink,
  type LinkKeeper,
  type ShareExpiry,
  type ShareLink,
} from '@/lib/shareLinks';
import type { TripVisibility } from '@/lib/tripList';
import { WITHDRAWN_MESSAGE, type TripDetails } from '@/lib/tripPatch';

interface ShareDialogProps {
  trip: TripDetails;
  open: boolean;
  onClose: () => void;
}

/** La dirección que no se ha podido copiar sale ya seleccionada. */
function selectOnShow(input: HTMLInputElement | null): void {
  input?.focus();
  input?.select();
}

const NO_STOPS = 'Añade una parada y podrás compartirlo.';
const NOT_SHARED = 'No se ha podido compartir el viaje.';

/**
 * «Compartir»: copiar el enlace y, plegado en «Opciones», quién puede verlo y sus
 * enlaces. El contenido solo existe con el diálogo abierto; el enlace copiado se
 * guarda aquí fuera, para volver a copiar el mismo mientras siga el editor.
 */
export function ShareDialog({ trip, open, onClose }: ShareDialogProps) {
  const [keeper] = useState(createLinkKeeper);
  const hasStops = useEditorStore((s) => s.saved.chapters.some((chapter) => chapter.stops.length > 0));
  const unknown = useEditorStore((s) => s.visibilityUnknown);
  const audience = unknown ? UNKNOWN_AUDIENCE : audienceSentence(trip.visibility);
  const withdrawn = trip.withdrawnAt != null;
  return (
    <Dialog open={open} onClose={onClose} title={`Compartir ${trip.title}`} description={withdrawn ? undefined : hasStops ? audience : NO_STOPS}>
      <ShareContent trip={trip} keeper={keeper} hasStops={hasStops} />
    </Dialog>
  );
}

function ShareContent({ trip, keeper, hasStops }: Pick<ShareDialogProps, 'trip'> & { keeper: LinkKeeper; hasStops: boolean }) {
  const store = useEditorStoreApi();
  const links = useMemo(() => shareLinksApi(trip.id), [trip.id]);
  const tripStatus = useEditorStore((s) => s.tripStatus);
  const tripMessage = useEditorStore((s) => s.tripMessage);
  const savingTrip = useEditorStore((s) => s.tripStatus === 'saving');
  const unknown = useEditorStore((s) => s.visibilityUnknown);
  const [list, setList] = useState<ShareLink[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [expiry, setExpiry] = useState<ShareExpiry>('DAYS_7');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  // Sin saber quién lo ve, las opciones salen abiertas: hay que volver a elegir.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const expanded = toggled ?? unknown;
  const [main, setMain] = useState<{ state: 'idle' | 'working' | 'copied' } | { state: 'manual'; url: string }>({ state: 'idle' });
  const [mainError, setMainError] = useState<string | null>(null);
  const optionsId = useId();
  const withdrawn = trip.withdrawnAt != null;
  // Hasta releer el viaje no se sabe si lo han retirado: lo que se copiara podría no abrir.
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void links.list().then((result) => {
      if (cancelled) return;
      if (result.ok) {
        keeper.reconcile(result.data);
        setList(result.data);
      } else {
        setListFailed(true);
        setError(result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [links, keeper]);

  useEffect(() => {
    let cancelled = false;
    void store
      .getState()
      .checkWithdrawal()
      .then(() => {
        if (cancelled) return;
        setChecking(false);
        void store.getState().checkVisibility();
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  // El enlace de un viaje privado no abre: se crea primero y, con él hecho, el viaje pasa a «Por enlace».
  async function openByLink(): Promise<boolean> {
    if (trip.visibility !== 'PRIVATE' && !unknown) return true;
    const saved = await store.getState().saveTripDetails({ visibility: 'LINK' });
    return saved !== null && saved.visibility !== 'PRIVATE';
  }

  async function create(chosen: ShareExpiry, fail: (message: string) => void) {
    const result = await links.create(chosen);
    if (!result.ok) {
      fail(result.message);
      return null;
    }
    setList((current) => [result.data.link, ...(current ?? [])]);
    return { id: result.data.link.id, token: result.data.token };
  }

  /** Si el viaje no pasa a «Por enlace», el recién creado se revoca; si tampoco se puede, queda en la lista sin abrir. */
  async function openOrDiscard(fresh: KeptLink | null, fail: (message: string) => void): Promise<boolean> {
    if (await openByLink()) return true;
    fail(NOT_SHARED);
    if (fresh !== null && (await links.revoke(fresh.id)).ok) {
      keeper.forget(fresh.id);
      setList((current) => current?.map((link) => (link.id === fresh.id ? { ...link, status: 'REVOKED', revokedAt: new Date().toISOString() } : link)) ?? null);
    }
    return false;
  }

  async function addressToCopy(): Promise<string | null> {
    const { origin } = window.location;
    if (trip.visibility === 'PUBLIC') return publicUrl(origin, trip.slug);
    const fresh: KeptLink[] = [];
    const link = await keeper.get(async () => {
      const made = await create('NEVER', setMainError);
      if (made !== null) fresh.push(made);
      return made;
    });
    if (link === null || !(await openOrDiscard(fresh[0] ?? null, setMainError))) return null;
    return shareUrl(origin, link.token);
  }

  // En un viaje privado, hasta leer la lista no se sabe qué enlaces de antes van a volver a abrir.
  const held = withdrawn || checking || unknown || (trip.visibility === 'PRIVATE' && list === null && !listFailed);

  function copyMain(): void {
    if (held || main.state === 'working') return;
    setMain({ state: 'working' });
    setMainError(null);
    // Sin ningún `await` antes: la copia se pide dentro del clic.
    void copyWhenReady(navigator, addressToCopy()).then((result) =>
      setMain(result.kind === 'manual' ? { state: 'manual', url: result.url } : { state: result.kind === 'copied' ? 'copied' : 'idle' }),
    );
  }

  async function chooseVisibility(visibility: TripVisibility): Promise<void> {
    if (visibility === trip.visibility && !unknown) return;
    setToggled(expanded);
    setMain({ state: 'idle' });
    await store.getState().saveTripDetails({ visibility });
  }

  async function createLink(): Promise<void> {
    setWorking(true);
    setError(null);
    setCopied(false);
    const link = await create(expiry, setError);
    if (link !== null && (await openOrDiscard(link, setError))) setRevealed(link.token);
    setWorking(false);
  }

  async function revokeLink(id: string): Promise<void> {
    setWorking(true);
    setError(null);
    const result = await links.revoke(id);
    if (!result.ok) {
      setError(result.message);
    } else {
      keeper.forget(id);
      setMain({ state: 'idle' });
      const next = await links.list();
      if (next.ok) {
        setList(next.data);
        setListFailed(false);
      }
    }
    setWorking(false);
  }

  async function copy(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError('No se ha podido copiar. Selecciona la dirección y cópiala a mano.');
    }
  }

  const url = revealed === null ? null : shareUrl(window.location.origin, revealed);
  const notice = unknown ? null : linksNotice(trip.visibility, withdrawn);
  const reopening = hasStops && !unknown && !withdrawn ? reopeningNotice(trip.visibility, listFailed ? null : (list ?? [])) : null;
  // A medias de compartir no se toca nada más: acabaría en «Enlace copiado» con un enlace que no abre.
  const busy = working || main.state === 'working';
  const now = new Date();

  return (
    <>
      {withdrawn ? <Notice tone="warn">{WITHDRAWN_MESSAGE}</Notice> : null}
      {unknown ? (
        <p role="alert" className="text-sm text-warn">
          Se ha cortado la conexión y no se ha podido comprobar el cambio. Vuelve a elegir quién puede verlo.
        </p>
      ) : null}
      {reopening === null ? null : <p className="text-sm text-warn">{reopening}</p>}
      {hasStops ? (
        <Button variant="primary" type="button" data-autofocus aria-disabled={held} className="min-h-11 shrink-0 aria-disabled:cursor-default aria-disabled:opacity-50" disabled={working || (savingTrip && main.state !== 'working')} onClick={copyMain}>
          {main.state === 'working' ? 'Copiando…' : main.state === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}
        </Button>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {main.state === 'copied' ? 'Enlace copiado' : ''}
      </span>
      {main.state === 'manual' ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-warn">
            No se ha podido copiar. Cópiala a mano.
          </p>
          <input
            readOnly
            aria-label="Dirección para copiar"
            value={main.url}
            ref={selectOnShow}
            onFocus={(event) => event.currentTarget.select()}
            className={`${inputClass} font-mono text-xs`}
          />
        </div>
      ) : null}
      <FormError message={withdrawn ? null : mainError} />
      <FormError message={tripStatus === 'failed' ? tripMessage : null} />
      {tripStatus === 'unverified' ? <VerifyNotice title="Verifica tu correo para publicar" /> : null}

      <Button variant="ghost" type="button" className="min-h-11 shrink-0 self-start" aria-expanded={expanded} aria-controls={optionsId} onClick={() => setToggled(!expanded)}>
        Opciones
        <span aria-hidden="true" className={expanded ? '-rotate-90' : 'rotate-90'}>
          <Icon name="chevron" />
        </span>
      </Button>
      <div id={optionsId} hidden={!expanded} className="flex flex-col gap-4 [&[hidden]]:hidden">
        <fieldset className="flex flex-col gap-2" disabled={savingTrip || busy}>
          <legend className="sr-only">Visibilidad</legend>
          {VISIBILITY_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-hairline px-3.5 py-3 has-[:checked]:border-accent has-[:checked]:bg-white/[0.04] data-[off]:cursor-default data-[off]:opacity-50"
              data-off={withdrawn && option.value !== 'PRIVATE' ? '' : undefined}
            >
              <input
                type="radio"
                name="visibility"
                value={option.value}
                disabled={withdrawn && option.value !== 'PRIVATE'}
                checked={!unknown && trip.visibility === option.value}
                onChange={() => void chooseVisibility(option.value)}
                className="mt-1 accent-accent"
              />
              <span className="flex flex-col">
                <span className="font-semibold text-title">{option.label}</span>
                <span className="text-sm text-secondary">{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <section className="flex flex-col gap-3" aria-label="Enlaces">
          <h3 className="font-mono text-xs tracking-[0.12em] text-secondary uppercase">Enlaces</h3>
          {notice === null ? null : <p className="text-sm text-secondary">{notice}</p>}

          {url === null ? null : (
            <div role="status" className="rounded-sm border border-ok/45 bg-ok/[0.06] p-3.5">
              <p className="mb-2 text-sm text-warn">Cópialo ahora. Por seguridad no se vuelve a mostrar.</p>
              <div className="flex gap-2">
                <input
                  readOnly
                  aria-label="Dirección del enlace"
                  value={url}
                  onFocus={(event) => event.currentTarget.select()}
                  className={`${inputClass} min-w-0 flex-1 font-mono text-xs`}
                />
                <Button type="button" onClick={() => void copy(url)}>
                  {copied ? 'Copiado' : 'Copiar'}
                </Button>
              </div>
            </div>
          )}

          {list === null ? (
            error === null ? <p className="text-sm text-secondary">Cargando enlaces…</p> : null
          ) : list.length === 0 ? (
            <p className="text-sm text-secondary">Aún no hay enlaces.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((link) => (
                <li key={link.id} className="flex items-center justify-between gap-3 rounded-lg border border-hairline px-3.5 py-2.5">
                  <div className={link.status === 'ACTIVE' ? '' : 'text-muted'}>
                    <p className="text-sm text-title">
                      <span className="mr-2 font-mono text-[11px] tracking-[0.06em] uppercase">{statusLabel(link.status)}</span>
                      {linkTitle(link)}
                    </p>
                    <p className="text-xs text-secondary">{linkDetail(link, now)}</p>
                  </div>
                  {link.status === 'ACTIVE' ? (
                    <Button size="sm" variant="danger" type="button" disabled={busy} onClick={() => void revokeLink(link.id)}>
                      Revocar
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="share-expiry" className="text-sm text-secondary-strong">
              Caduca
            </label>
            <select id="share-expiry" className={`${inputClass} w-auto! disabled:opacity-50`} value={expiry} disabled={withdrawn} onChange={(e) => setExpiry(e.target.value as ShareExpiry)}>
              {EXPIRY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Button type="button" disabled={busy || savingTrip || unknown || withdrawn || checking} onClick={() => void createLink()}>
              Crear enlace
            </Button>
          </div>
          <FormError message={error} />
        </section>
      </div>
    </>
  );
}
