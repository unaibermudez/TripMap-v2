import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, replace, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { useNewTrip } from '@/api/newTrip';
import type { components } from '@/api/schema';
import { fetchTrash, restoreTrip, type Trash } from '@/api/trash';
import { VerifyStrip } from '@/components/EmailVerification';
import { FormError } from '@/components/Field';
import { SkeletonList } from '@/components/Skeleton';
import { Button, ButtonLink } from '@/components/Button';
import { TripThumb } from '@/components/TripThumb';
import { CatalogCard } from '@/components/CatalogCard';
import { Dialog } from '@/components/Dialog';
import { useDuplicate } from '@/components/DuplicateFlow';
import { HeaderMenu, MenuAction, MenuLink, MenuSeparator } from '@/components/HeaderMenu';
import { Icon } from '@/components/Icon';
import { useStartNewTrip } from '@/components/NewTrip';
import { SessionOnly } from '@/components/SessionOnly';
import { PageShell } from '@/components/SiteHeader';
import { TripLimitHint } from '@/components/TripLimitHint';
import { restoredToast, TripToast, type Toast } from '@/components/TripToast';
import { buttonClasses } from '@/lib/buttonClass';
import { initAuth, useAuth } from '@/lib/auth';
import type { CatalogEntry } from '@/lib/catalog';
import { isUntouched } from '@/lib/newTrip';
import { needsProfile } from '@/lib/profile';
import { NETWORK_ERROR } from '@/lib/itinerarySave';
import { parseProblem, problemMessage } from '@/lib/problem';
import { DEFAULT_RETENTION_DAYS, deleteTripText, trashLinkLabel } from '@/lib/trash';
import {
  THUMB_BOX,
  countLabel,
  rowActions,
  starterEntries,
  thumbOf,
  tripMeta,
  visibilityLabel,
  visibilityTone,
  type ChipTone,
} from '@/lib/tripList';

type TripSummary = components['schemas']['TripSummary'];

/** Mensaje de una respuesta de error de la API (cuotas incluidas: 409 y 429 traen su título y detalle). */
function apiError(body: unknown, fallback: string): string {
  return problemMessage(parseProblem(body), fallback);
}

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: 'border-line text-body',
  accent: 'border-accent/45 text-accent',
  ok: 'border-ok/40 text-ok',
};

function Chip({ tone = 'neutral', children }: { tone?: ChipTone; children: string }) {
  return (
    <span className={`inline-flex h-6 items-center rounded-sm border px-2 font-mono text-[11px] leading-none font-medium tracking-wider uppercase ${CHIP_TONE[tone]}`}>
      {children}
    </span>
  );
}

const THUMB_BOX_CLASS = 'h-14 w-[72px] sm:h-[88px] sm:w-[132px]';

/** Miniatura de la fila: la portada, el trazo en un mini mapa o, sin nada de eso, un marcador. Es decorativa: el título va al lado. */
function TripRow({ trip, onDelete }: { trip: TripSummary; onDelete: (trip: TripSummary) => void }) {
  const actions = rowActions(trip);
  return (
    <li className="relative flex items-center gap-3 border-b border-hairline px-3 py-3 first:rounded-t-lg last:rounded-b-lg last:border-b-0 hover:bg-raised/60 sm:gap-5 sm:px-5 sm:py-4">
      <TripThumb thumb={thumbOf(trip)} className={THUMB_BOX_CLASS} />
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-xl leading-tight text-title sm:text-2xl">
          {/* Enlace extendido: toda la fila lleva al editor; los controles de la derecha quedan por encima. */}
          <Link to={`/mis-viajes/${trip.id}/editar`} className="break-words no-underline after:absolute after:inset-0 hover:underline">
            {trip.title}
          </Link>
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Chip tone={visibilityTone(trip.visibility)}>{visibilityLabel(trip.visibility)}</Chip>
        </div>
        <p className="mt-2 font-mono text-xs text-muted">{tripMeta(trip)}</p>
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        {/* En móvil van en el menú. El `hidden` va fuera: en el botón perdería contra su `inline-flex`. */}
        <div className="hidden gap-2 sm:flex">
          <ButtonLink variant="secondary" to={`/mis-viajes/${trip.id}/editar`} aria-label={`Editar ${trip.title}`}>
            Editar
          </ButtonLink>
          <ButtonLink variant="ghost" to={`/mis-viajes/${trip.id}/ver`} aria-label={`Ver ${trip.title}`}>
            Ver
          </ButtonLink>
        </div>
        <HeaderMenu
          buttonLabel={`Más acciones de ${trip.title}`}
          buttonClassName={buttonClasses('ghost', 'md')}
          button={<span aria-hidden="true" className="text-lg leading-none tracking-widest">…</span>}
        >
          {actions.map((action) => {
            switch (action.key) {
              case 'edit':
                return (
                  <MenuLink key="edit" to={action.to ?? ''} className="sm:hidden">
                    Editar
                  </MenuLink>
                );
              case 'view':
                return (
                  <MenuLink key="view" to={action.to ?? ''} className="sm:hidden">
                    Ver
                  </MenuLink>
                );
              case 'public':
                return (
                  <MenuLink key="public" to={action.to ?? ''}>
                    Ver público
                  </MenuLink>
                );
              case 'delete':
                return (
                  <div key="delete">
                    <MenuSeparator />
                    <MenuAction className="text-error" onClick={() => onDelete(trip)}>
                      Borrar
                    </MenuAction>
                  </div>
                );
            }
          })}
        </HeaderMenu>
      </div>
    </li>
  );
}

function EmptyTrips({ onCreate, busy }: { onCreate: () => void; busy: boolean }) {
  return (
    <section aria-labelledby="empty-title" className="flex flex-col items-center rounded-lg border border-hairline bg-plate px-6 py-10 text-center sm:px-10 sm:py-12">
      <svg width="260" height="90" viewBox="0 0 260 90" fill="none" aria-hidden="true" className="max-w-full">
        <path d="M34 70c40 0 36-30 76-30s34 20 78 20 30-34 44-34" className="stroke-muted" strokeWidth="1.5" strokeDasharray="2 5" strokeLinecap="round" />
        <circle cx="34" cy="70" r="7" className="fill-title" />
        <circle cx="110" cy="40" r="5" className="fill-basalt stroke-title" strokeWidth="2" />
        <circle cx="188" cy="60" r="5" className="fill-basalt stroke-title" strokeWidth="2" />
        <circle cx="232" cy="26" r="7" className="fill-accent" />
      </svg>
      <h2 id="empty-title" className="mt-4 font-serif text-3xl leading-tight text-title">
        Todavía no tienes viajes
      </h2>
      <p className="mt-2.5 mb-6 max-w-[440px] text-body">Crea uno en blanco, o copia una idea de viaje y cámbiale las fechas: se copia entera y es solo tuya.</p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <Button variant="primary" size="lg" disabled={busy} onClick={onCreate}>
          Crear mi primer viaje
        </Button>
        <ButtonLink variant="secondary" size="lg" to="/#catalogo">
          Ver viajes
        </ButtonLink>
      </div>
    </section>
  );
}

/** «Para empezar»: ideas de viaje del catálogo que se copian con tu fecha. */
function Starters({ entries, onDuplicate }: { entries: CatalogEntry[]; onDuplicate: (slug: string) => void }) {
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby="starters-title" className="mt-4">
      <h2 id="starters-title" className="font-serif text-2xl font-medium text-title">
        Para empezar
      </h2>
      <p className="mt-3 text-[15px] font-semibold text-title">Ideas de viaje</p>
      <p className="mt-1 text-sm text-body">Cópiala, cámbiale lo que quieras y es solo tuya.</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <CatalogCard key={entry.id} entry={entry} idea onDuplicate={() => onDuplicate(entry.slug)} />
        ))}
      </div>
    </section>
  );
}

function TripsList() {
  const [all, setTrips] = useState<TripSummary[] | null>(null);
  // Los viajes sin estrenar no se enseñan ni cuentan: en cuanto se toca algo, aparecen.
  const trips = all === null ? null : all.filter((trip) => !isUntouched(trip));
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TripSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const newTrip = useStartNewTrip('page');
  const creating = useNewTrip((s) => s.busy);
  const createFailure = useNewTrip((s) => (s.failure?.origin === 'page' ? s.failure : null));
  const [trash, setTrash] = useState<Trash | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Por viaje: el «Deshacer» de uno en vuelo no bloquea el de otro.
  const undoing = useRef(new Set<string>());
  const [catalogTemplates, setCatalogTemplates] = useState<CatalogEntry[]>([]);

  /** No lanza: si no se puede leer, deja el mensaje y devuelve `false`. */
  const load = useCallback(async (): Promise<boolean> => {
    try {
      const { data, error: body } = await api.GET('/api/v1/trips', { params: { query: { size: 100 } } });
      if (data === undefined) setError(apiError(body, 'No se han podido cargar tus viajes.'));
      else setTrips(data.items);
      return data !== undefined;
    } catch {
      setError(NETWORK_ERROR);
      return false;
    }
  }, []);

  // Aparte de la lista: si la papelera no se puede leer, la página se ve igual, sin su enlace.
  const loadTrash = useCallback(async () => setTrash(await fetchTrash()), []);

  useEffect(() => {
    void load();
    void loadTrash();
  }, [load, loadTrash]);

  // Con pocos viajes se ofrecen ideas de viaje del catálogo; si no se puede leer, simplemente no salen.
  const wantsStarters = trips !== null && starterEntries([0], trips.length).length > 0;
  useEffect(() => {
    if (!wantsStarters) return;
    let cancelled = false;
    api
      .GET('/api/v1/public/catalog')
      .then(({ data }) => {
        if (!cancelled && data !== undefined) setCatalogTemplates(data.templates);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [wantsStarters]);

  const duplicate = useDuplicate();

  function closeDelete(): void {
    // Tras un fallo de red no se sabe si se ha borrado: se vuelve a leer.
    if (deleteError !== null) {
      void load();
      void loadTrash();
    }
    setDeleting(null);
    setDeleteError(null);
  }

  async function confirmDelete(byKeyboard: boolean): Promise<void> {
    if (deleting === null) return;
    const trip = deleting;
    setBusy(true);
    setError(null);
    setDeleteError(null);
    setToast(null);
    let response: Response;
    let body: unknown;
    try {
      ({ response, error: body } = await api.DELETE('/api/v1/trips/{id}', { params: { path: { id: trip.id } } }));
    } catch {
      setBusy(false);
      setDeleteError('No sabemos si el viaje se ha borrado: ha fallado la conexión. Inténtalo de nuevo.');
      return;
    }
    // Un 404 es que ya estaba borrado (quizá por un intento cuya respuesta se perdió).
    const deleted = response.ok || response.status === 404;
    if (deleted) await Promise.all([load(), loadTrash()]);
    // El diálogo tiene que estar cerrado antes de mover el foco: detrás de él, todo está inerte.
    flushSync(() => {
      setBusy(false);
      setDeleting(null);
      if (deleted) setToast(trashedToast(trip, byKeyboard));
      else setError(apiError(body, 'No se ha podido borrar el viaje.'));
    });
    // La fila (y su menú) ya no existe. Con teclado, el foco va a «Deshacer»; si no, al título de la página.
    if (!deleted || !byKeyboard) heading.current?.focus();
  }

  function trashedToast(trip: TripSummary, focus: boolean): Toast {
    return {
      key: `trashed-${trip.id}`,
      title: `«${trip.title}», en la papelera`,
      action: { label: 'Deshacer', onClick: (byKeyboard) => void undo(trip, byKeyboard) },
      focus,
    };
  }

  async function undo(trip: TripSummary, byKeyboard: boolean): Promise<void> {
    if (undoing.current.has(trip.id)) return;
    undoing.current.add(trip.id);
    setError(null);
    const result = await restoreTrip(trip.id);
    let loaded = true;
    if (result.kind !== 'failed') [loaded] = await Promise.all([load(), loadTrash()]);
    // Si entretanto se ha borrado otro viaje, su aviso se queda (y el foco, donde esté).
    let own = true;
    flushSync(() => {
      setToast((current) => {
        own = current === null || current.key === `trashed-${trip.id}`;
        if (!own) return current;
        return result.kind === 'ok' ? restoredToast(trip, byKeyboard) : null;
      });
      if (result.kind !== 'ok') setError(result.message);
      else if (!loaded) setError(`«${trip.title}» se ha recuperado, pero no se ha podido actualizar la lista.`);
    });
    undoing.current.delete(trip.id);
    if (own && (result.kind !== 'ok' || !byKeyboard)) heading.current?.focus();
  }

  return (
    <PageShell>
      <main className={`mx-auto flex max-w-[960px] flex-col gap-5 px-4 pt-6 sm:px-6 sm:pt-10 ${toast === null ? 'pb-16' : 'pb-40'}`}>
        <VerifyStrip />
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="font-serif text-3xl leading-tight font-medium text-title outline-none sm:text-[44px]">
              Mis viajes
            </h1>
            {trips !== null && trips.length > 0 ? <p className="mt-1.5 text-sm text-body sm:text-[15px]">{countLabel(trips.length)}</p> : null}
          </div>
          {trips !== null && trips.length === 0 ? null : (
            <Button variant="primary" size="lg" type="button" disabled={creating} onClick={() => void newTrip()}>
              Nuevo viaje
            </Button>
          )}
        </div>
        <Dialog
          open={deleting !== null}
          onClose={closeDelete}
          alert
          size="sm"
          title="¿Borrar este viaje?"
          description={deleting === null ? undefined : deleteTripText(deleting.title, trash?.retentionDays ?? DEFAULT_RETENTION_DAYS)}
          actions={
            <>
              <Button type="button" onClick={closeDelete} data-autofocus>
                Cancelar
              </Button>
              <Button variant="danger" type="button" disabled={busy} onClick={(event) => void confirmDelete(event.detail === 0)}>
                Sí, borrar
              </Button>
            </>
          }
        >
          <FormError message={deleteError} />
        </Dialog>
        <FormError message={createFailure?.message ?? null} />
        {createFailure?.tripLimit === true && <TripLimitHint />}
        <FormError message={error} />
        {trips === null ? (
          error === null ? <SkeletonList label="Cargando…" /> : null
        ) : trips.length === 0 ? (
          <EmptyTrips busy={creating} onCreate={() => void newTrip()} />
        ) : (
          <ul className="rounded-lg border border-hairline bg-plate">
            {trips.map((trip) => (
              <TripRow key={trip.id} trip={trip} onDelete={setDeleting} />
            ))}
          </ul>
        )}
        {trips === null ? null : <Starters entries={starterEntries(catalogTemplates, trips.length)} onDuplicate={duplicate.request} />}
        {duplicate.dialog}
        {trips !== null && trash !== null && trash.items.length > 0 && (
          <Link to="/mis-viajes/papelera" className="inline-flex min-h-11 items-center gap-2 self-center text-sm text-muted no-underline hover:text-title hover:underline">
            <Icon name="trash" />
            {trashLinkLabel(trash.items.length)}
          </Link>
        )}
        <TripToast toast={toast} onExpire={() => setToast(null)} />
      </main>
    </PageShell>
  );
}

/**
 * `?nuevo` es el enlace directo de «Nuevo viaje»: con sesión, crea o reutiliza
 * el viaje y lleva a su editor. Va en el loader y no en un efecto, que con
 * `StrictMode` crearía dos. Sin sesión, o si falla, se pinta la página.
 */
export function loader({ request }: LoaderFunctionArgs): Promise<null> | null {
  if (!new URL(request.url).searchParams.has('nuevo')) return null;
  return (async () => {
    await initAuth();
    const { status, user } = useAuth.getState();
    // Sin @usuario se pide antes el perfil, y al guardarlo se vuelve a pasar por aquí.
    if (status !== 'authenticated' || needsProfile(user)) return null;
    const id = await useNewTrip.getState().open('page');
    if (id !== null) throw replace(`/mis-viajes/${id}/editar`);
    return null;
  })();
}

export function TripsPage() {
  return (
    <SessionOnly>
      <TripsList />
    </SessionOnly>
  );
}
