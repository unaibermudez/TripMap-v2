import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Field } from '@/components/Field';
import { useTripStore } from '@/components/TripStoreProvider';
import { shareLink, shareUrl } from '@/lib/share';

const COPIED_MS = 4000;

type Share = (stop?: { id: string; name: string }) => void;

const ShareContext = createContext<Share | null>(null);

type Outcome = { kind: 'copied' } | { kind: 'failed'; url: string } | null;

/**
 * Compartir desde el visor. Sin `slug` (enlace secreto, viaje que no es público) no hay botones.
 * El aviso vive aquí, fuera de las hojas, que recortan lo que no les cabe.
 */
export function ShareProvider({ slug, children }: { slug: string | undefined; children: ReactNode }) {
  const title = useTripStore((state) => state.trip.title);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const view = useTripStore((state) => `${state.isIntro} ${state.isOverview} ${state.currentStopIndex}`);

  // El aviso, y sobre todo el enlace a mano, son de lo que se estaba viendo.
  useEffect(() => setOutcome(null), [view]);

  useEffect(() => {
    if (outcome?.kind !== 'copied') return;
    const timer = window.setTimeout(() => setOutcome(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const share = useMemo<Share | null>(() => {
    if (slug === undefined) return null;
    return (stop) => {
      setOutcome(null);
      const url = shareUrl(window.location.origin, slug, stop?.id);
      const name = stop === undefined ? title : `${stop.name} · ${title}`;
      void shareLink(navigator, { title: name, url }).then((result) => {
        if (result === 'copied') setOutcome({ kind: 'copied' });
        if (result === 'failed') setOutcome({ kind: 'failed', url });
      });
    };
  }, [slug, title]);

  return (
    <ShareContext.Provider value={share}>
      {children}
      {share !== null && (
        // Donde el aviso de copia creada: sobre el mapa, sin tapar la navegación.
        <div className="pointer-events-none absolute inset-x-3 top-[calc(var(--safe-t)+128px)] z-[4] md:top-[68px] md:right-auto md:left-[calc(var(--panel-w)+16px)] md:w-[360px]">
          {/* Siempre montado: un lector solo anuncia lo que cambia dentro. */}
          <div role="status">
            {outcome?.kind === 'copied' && (
              <p className="rounded-xl bg-title px-3.5 py-3 text-sm font-medium text-basalt shadow-[0_4px_16px_rgb(0_0_0/0.35)]">Enlace copiado</p>
            )}
            {outcome?.kind === 'failed' && <span className="sr-only">No se ha podido copiar. Copia el enlace a mano.</span>}
          </div>
          {outcome?.kind === 'failed' && (
            <div
              className="pointer-events-auto rounded-xl border border-line bg-plate p-3 shadow-[0_4px_16px_rgb(0_0_0/0.35)]"
              // Las flechas mueven el cursor del enlace y Esc cierra el aviso, no cambian el visor.
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Escape') setOutcome(null);
              }}
            >
              <Field label="Copia este enlace" readOnly autoFocus value={outcome.url} onFocus={(event) => event.target.select()} />
              <button
                type="button"
                onClick={() => setOutcome(null)}
                className="mt-2 flex min-h-12 w-full cursor-pointer items-center justify-center rounded-full bg-raised-2 text-base font-semibold text-title"
              >
                Cerrar
              </button>
            </div>
          )}
        </div>
      )}
    </ShareContext.Provider>
  );
}

function ShareIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8" />
    </svg>
  );
}

/** «Compartir» la parada abierta, junto a «Cómo llegar». */
export function ShareStopButton({ id, name }: { id: string; name: string }) {
  const share = useContext(ShareContext);
  if (share === null) return null;
  return (
    <button
      type="button"
      aria-label={`Compartir ${name}`}
      onClick={() => share({ id, name })}
      className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border border-line px-5 text-[15px] font-semibold text-title hover:bg-white/5"
    >
      <ShareIcon />
      Compartir
    </button>
  );
}

/** «Compartir» el viaje; en una hoja sin sitio, solo el icono. */
export function ShareTripButton({ compact }: { compact: boolean }) {
  const share = useContext(ShareContext);
  if (share === null) return null;
  return (
    <button
      type="button"
      aria-label="Compartir el viaje"
      title="Compartir el viaje"
      onClick={() => share()}
      className={`flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-raised-2 text-base font-semibold text-title ${compact ? 'w-12' : 'px-5'}`}
    >
      <ShareIcon />
      {!compact && 'Compartir'}
    </button>
  );
}
