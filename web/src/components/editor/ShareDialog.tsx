import { useEffect, useMemo, useRef, useState } from 'react';
import { shareLinksApi } from '@/api/shareLinks';
import { tripApi } from '@/api/trip';
import { VerifyNotice } from '@/components/EmailVerification';
import { FormError } from '@/components/Field';
import { useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { buttonClass, inputClass } from '@/components/SiteHeader';
import {
  EXPIRY_OPTIONS,
  VISIBILITY_OPTIONS,
  linkDetail,
  linksNotice,
  linkTitle,
  shareUrl,
  statusLabel,
  type ShareExpiry,
  type ShareLink,
} from '@/lib/shareLinks';
import type { TripVisibility } from '@/lib/tripList';
import type { TripDetails } from '@/lib/tripPatch';

interface ShareDialogProps {
  trip: TripDetails;
  open: boolean;
  onClose: () => void;
  onTripChange: (trip: TripDetails) => void;
}

/**
 * «Compartir»: quién puede ver el viaje y sus enlaces. Es un `<dialog>` nativo en
 * modal (foco atrapado, Esc cierra, el foco vuelve al botón). El contenido solo
 * existe con el diálogo abierto, así que la dirección de un enlace recién creado
 * se pierde al cerrar: solo se enseña una vez.
 */
export function ShareDialog({ trip, open, onClose, onTripChange }: ShareDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  // El puente con el DOM: el diálogo se abre y se cierra con métodos.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={`Compartir ${trip.title}`}
      onClose={onClose}
      className="plate m-auto w-[min(34rem,calc(100%-2rem))] max-w-none p-0 text-ui backdrop:bg-black/60"
    >
      {open ? <ShareContent trip={trip} onClose={onClose} onTripChange={onTripChange} /> : null}
    </dialog>
  );
}

function ShareContent({ trip, onClose, onTripChange }: Omit<ShareDialogProps, 'open'>) {
  const store = useEditorStoreApi();
  const links = useMemo(() => shareLinksApi(trip.id), [trip.id]);
  const tripStatus = useEditorStore((s) => s.tripStatus);
  const tripMessage = useEditorStore((s) => s.tripMessage);
  // El PATCH de la visibilidad y el PUT del itinerario comparten versión: mientras uno guarda, el otro espera.
  const savingTrip = useEditorStore((s) => s.tripStatus === 'saving' || s.saveStatus === 'saving' || s.saveStatus === 'reloading');
  const [list, setList] = useState<ShareLink[] | null>(null);
  const [expiry, setExpiry] = useState<ShareExpiry>('DAYS_7');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void links.list().then((result) => {
      if (cancelled) return;
      if (result.ok) setList(result.data);
      else setError(result.message);
    });
    return () => {
      cancelled = true;
    };
  }, [links]);

  async function chooseVisibility(visibility: TripVisibility): Promise<void> {
    if (visibility === trip.visibility) return;
    const outcome = await store.getState().saveTripDetails(tripApi(trip.id), { visibility });
    if (outcome !== null) onTripChange(outcome.trip);
  }

  async function createLink(): Promise<void> {
    setWorking(true);
    setError(null);
    setCopied(false);
    // El enlace de un viaje privado no abre: antes de crearlo, el viaje pasa a «Por enlace».
    if (trip.visibility === 'PRIVATE') {
      const outcome = await store.getState().saveTripDetails(tripApi(trip.id), { visibility: 'LINK' });
      if (outcome !== null) onTripChange(outcome.trip);
      if (outcome === null || outcome.trip.visibility === 'PRIVATE') {
        setWorking(false);
        return;
      }
    }
    const result = await links.create(expiry);
    if (result.ok) {
      setRevealed(result.data.token);
      setList((current) => [result.data.link, ...(current ?? [])]);
    } else {
      setError(result.message);
    }
    setWorking(false);
  }

  async function revokeLink(id: string): Promise<void> {
    setWorking(true);
    setError(null);
    const result = await links.revoke(id);
    if (!result.ok) {
      setError(result.message);
    } else {
      const next = await links.list();
      if (next.ok) setList(next.data);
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
  const notice = linksNotice(trip.visibility);
  const now = new Date();

  return (
    <div className="flex flex-col gap-5 p-6">
      <div>
        <h2 className="font-serif text-2xl font-medium text-title">Compartir {trip.title}</h2>
        <p className="mt-1 text-sm text-secondary">Quién puede verlo</p>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={savingTrip}>
        <legend className="sr-only">Visibilidad</legend>
        {VISIBILITY_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-hairline px-3.5 py-3 has-[:checked]:border-[#7fd1c4] has-[:checked]:bg-white/[0.04]"
          >
            <input
              type="radio"
              name="visibility"
              value={option.value}
              checked={trip.visibility === option.value}
              onChange={() => void chooseVisibility(option.value)}
              className="mt-1 accent-[#7fd1c4]"
            />
            <span className="flex flex-col">
              <span className="font-semibold text-title">{option.label}</span>
              <span className="text-sm text-secondary">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <FormError message={tripStatus === 'invalid' || tripStatus === 'failed' ? tripMessage : null} />
      {tripStatus === 'unverified' ? <VerifyNotice title="Verifica tu email para publicar" /> : null}
      {tripStatus === 'conflict' ? (
        <p role="alert" className="text-sm text-red-300">
          Alguien ha cambiado el viaje. Se ha leído su versión actual; vuelve a elegir.
        </p>
      ) : null}

      <section className="flex flex-col gap-3" aria-label="Enlaces">
        <h3 className="font-mono text-xs tracking-[0.12em] text-secondary uppercase">Enlaces</h3>
        {notice === null ? null : <p className="text-sm text-secondary">{notice}</p>}

        {url === null ? null : (
          <div role="status" className="rounded-xl border border-[#7fd1c4] bg-white/[0.04] p-3.5">
            <p className="mb-2 text-sm text-[#e8c37a]">Cópialo ahora. Por seguridad no se vuelve a mostrar.</p>
            <div className="flex gap-2">
              <input
                readOnly
                aria-label="Dirección del enlace"
                value={url}
                onFocus={(event) => event.currentTarget.select()}
                className={`${inputClass} min-w-0 flex-1 font-mono text-xs`}
              />
              <button type="button" className={buttonClass} onClick={() => void copy(url)}>
                {copied ? 'Copiado' : 'Copiar'}
              </button>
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
              <li key={link.id} className="flex items-center justify-between gap-3 rounded-xl border border-hairline px-3.5 py-2.5">
                <div className={link.status === 'ACTIVE' ? '' : 'text-muted'}>
                  <p className="text-sm text-title">
                    <span className="mr-2 font-mono text-[11px] tracking-[0.06em] uppercase">{statusLabel(link.status)}</span>
                    {linkTitle(link)}
                  </p>
                  <p className="text-xs text-secondary">{linkDetail(link, now)}</p>
                </div>
                {link.status === 'ACTIVE' ? (
                  <button type="button" className={buttonClass} disabled={working} onClick={() => void revokeLink(link.id)}>
                    Revocar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="share-expiry" className="text-sm text-secondary-strong">
            Caduca
          </label>
          <select id="share-expiry" className={`${inputClass} w-auto!`} value={expiry} onChange={(e) => setExpiry(e.target.value as ShareExpiry)}>
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button type="button" className={buttonClass} disabled={working || savingTrip} onClick={() => void createLink()}>
            Crear enlace
          </button>
        </div>
        <FormError message={error} />
      </section>

      <div className="flex justify-end">
        <button type="button" className={buttonClass} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
