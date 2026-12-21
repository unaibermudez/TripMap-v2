import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { VerifyStrip } from '@/components/EmailVerification';
import { Field, FormError } from '@/components/Field';
import { LoadingPage } from '@/components/MessagePage';
import { SkeletonList } from '@/components/Skeleton';
import { Button, ButtonLink } from '@/components/Button';
import { CatalogCard } from '@/components/CatalogCard';
import { Dialog } from '@/components/Dialog';
import { useDuplicate } from '@/components/DuplicateFlow';
import { HeaderMenu, MenuAction, MenuLink, MenuSeparator } from '@/components/HeaderMenu';
import { RadioCards } from '@/components/RadioCards';
import { PageShell } from '@/components/SiteHeader';
import { buttonClasses } from '@/lib/buttonClass';
import { useAuth } from '@/lib/auth';
import type { CatalogEntry } from '@/lib/catalog';
import { readFilter, writeFilter } from '@/lib/catalogFilter';
import { parseProblem, problemMessage } from '@/lib/problem';
import {
  KIND_OPTIONS,
  THUMB_BOX,
  TRIP_FILTERS,
  VISIBILITY_OPTIONS,
  countLabel,
  filterTrips,
  kindLabel,
  rowActions,
  starterEntries,
  thumbOf,
  tripFilterEmptyText,
  tripMeta,
  visibilityLabel,
  visibilityTone,
  type ChipTone,
  type Thumb as ThumbData,
  type TripKind,
  type TripVisibility,
} from '@/lib/tripList';

type TripSummary = components['schemas']['TripSummary'];

/** Mensaje de una respuesta de error de la API (cuotas incluidas: 409 y 429 traen su título y detalle). */
function apiError(body: unknown, fallback: string): string {
  return problemMessage(parseProblem(body), fallback);
}

const FORM_ID = 'new-trip-form';

function NewTripDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TripKind>('JOURNEY');
  const [visibility, setVisibility] = useState<TripVisibility>('PRIVATE');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // El diálogo conserva el estado mientras la página vive: cada apertura empieza limpia.
  useEffect(() => {
    if (!open) return;
    setTitle('');
    setKind('JOURNEY');
    setVisibility('PRIVATE');
    setFields({});
    setError(null);
  }, [open]);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const { data, error: body } = await api.POST('/api/v1/trips', { body: { title, kind, visibility } });
    setBusy(false);
    if (data !== undefined) {
      onCreated(data.id);
      return;
    }
    const problem = parseProblem(body);
    setFields(problem.fields);
    if (Object.keys(problem.fields).length === 0) setError(problemMessage(problem, 'No se ha podido crear el viaje.'));
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Nuevo viaje"
      actions={
        <>
          <Button type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form={FORM_ID} disabled={busy}>
            Crear viaje
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate aria-label="Nuevo viaje">
        <Field label="Título" required maxLength={200} data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} error={fields['title']} />
        <RadioCards legend="¿Qué es?" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        <RadioCards legend="Visibilidad" options={VISIBILITY_OPTIONS} value={visibility} onChange={setVisibility} />
        <FormError message={error} />
      </form>
    </Dialog>
  );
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

const THUMB_BOX_CLASS = 'h-14 w-[72px] shrink-0 overflow-hidden rounded-md border border-hairline bg-raised sm:h-[88px] sm:w-[132px]';

/** Miniatura de la fila: la portada, el trazo en un mini mapa o, sin nada de eso, un marcador. Es decorativa: el título va al lado. */
function Thumb({ thumb }: { thumb: ThumbData }) {
  if (thumb.kind === 'cover') {
    const { src, width, height, focus } = thumb.cover;
    return (
      <div aria-hidden="true" className={THUMB_BOX_CLASS}>
        <img src={src} alt="" width={width} height={height} loading="lazy" decoding="async" className="block size-full object-cover" style={focus === null ? undefined : { objectPosition: focus }} />
      </div>
    );
  }
  if (thumb.kind === 'trace') {
    return (
      <div aria-hidden="true" className={THUMB_BOX_CLASS}>
        <svg viewBox={`0 0 ${THUMB_BOX.width} ${THUMB_BOX.height}`} fill="none" className="block size-full">
          <path d={thumb.d} className="stroke-accent" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={thumb.start[0]} cy={thumb.start[1]} r="3.5" className="fill-title" />
        </svg>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className={`${THUMB_BOX_CLASS} flex items-center justify-center`}>
      <svg viewBox="0 0 60 36" fill="none" className="w-3/5">
        <path d="M6 30c10 0 8-12 18-12s8-12 18-12 6 6 12 6" className="stroke-muted" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 4" />
        <circle cx="6" cy="30" r="3" className="fill-title" />
        <circle cx="54" cy="12" r="3" className="fill-accent" />
      </svg>
    </div>
  );
}

function TripRow({ trip, onDelete }: { trip: TripSummary; onDelete: (trip: TripSummary) => void }) {
  const actions = rowActions(trip);
  return (
    <li className="relative flex items-center gap-3 border-b border-hairline px-3 py-3 first:rounded-t-lg last:rounded-b-lg last:border-b-0 hover:bg-raised/60 sm:gap-5 sm:px-5 sm:py-4">
      <Thumb thumb={thumbOf(trip)} />
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-xl leading-tight text-title sm:text-2xl">
          {/* Enlace extendido: toda la fila lleva al editor; los controles de la derecha quedan por encima. */}
          <Link to={`/mis-viajes/${trip.id}/editar`} className="break-words no-underline after:absolute after:inset-0 hover:underline">
            {trip.title}
          </Link>
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Chip>{kindLabel(trip.kind)}</Chip>
          <Chip tone={visibilityTone(trip.visibility)}>{visibilityLabel(trip.visibility)}</Chip>
        </div>
        <p className="mt-2 font-mono text-xs text-muted">{tripMeta(trip)}</p>
      </div>
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        <ButtonLink variant="secondary" to={`/mis-viajes/${trip.id}/editar`} className="hidden sm:inline-flex" aria-label={`Editar ${trip.title}`}>
          Editar
        </ButtonLink>
        <ButtonLink variant="ghost" to={`/mis-viajes/${trip.id}/ver`} className="hidden sm:inline-flex" aria-label={`Ver ${trip.title}`}>
          Ver
        </ButtonLink>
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

function EmptyTrips({ onCreate }: { onCreate: () => void }) {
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
      <p className="mt-2.5 mb-6 max-w-[440px] text-body">Crea uno en blanco, o parte de un itinerario y cámbiale las fechas: se copia entero y es solo tuyo.</p>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <Button variant="primary" size="lg" onClick={onCreate}>
          Crear mi primer viaje
        </Button>
        <ButtonLink variant="secondary" size="lg" to="/#catalogo">
          Ver itinerarios
        </ButtonLink>
      </div>
    </section>
  );
}

/** «Para empezar»: itinerarios del catálogo que se duplican con tu fecha. */
function Starters({ entries, onDuplicate }: { entries: CatalogEntry[]; onDuplicate: (slug: string) => void }) {
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby="starters-title" className="mt-4">
      <h2 id="starters-title" className="font-serif text-2xl font-medium text-title">
        Para empezar
      </h2>
      <p className="mt-1 text-sm text-body">Itinerarios públicos: se copian enteros y son solo tuyos.</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <CatalogCard key={entry.id} entry={entry} kind="template" onDuplicate={() => onDuplicate(entry.slug)} />
        ))}
      </div>
    </section>
  );
}

function TripsList() {
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TripSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();
  // «Nuevo viaje» de la cabecera llega con `?nuevo=1`: abre el alta y deja la URL limpia.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.has('nuevo')) return;
    setCreating(true);
    // Solo se quita `nuevo`: un filtro `tipo` en la URL se conserva.
    const rest = new URLSearchParams(params);
    rest.delete('nuevo');
    setParams(rest, { replace: true });
  }, [params, setParams]);
  const filter = readFilter(params);
  const [catalogTemplates, setCatalogTemplates] = useState<CatalogEntry[]>([]);

  const load = useCallback(async () => {
    const { data, error: body } = await api.GET('/api/v1/trips', { params: { query: { size: 100 } } });
    if (data === undefined) setError(apiError(body, 'No se han podido cargar tus viajes.'));
    else setTrips(data.items);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Con pocos viajes se ofrecen itinerarios del catálogo; si no se puede leer, simplemente no salen.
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

  const duplicate = useDuplicate(() => {
    // El botón de «Para empezar» que abrió el diálogo puede desaparecer al recargar, y el diálogo devuelve el
    // foco al cerrarse: se pasa al título cuando la lista ya está recargada.
    void load().then(() => heading.current?.focus());
  });
  const visible = trips === null ? [] : filterTrips(trips, filter);

  async function confirmDelete(): Promise<void> {
    if (deleting === null) return;
    setBusy(true);
    setError(null);
    const { response, error: body } = await api.DELETE('/api/v1/trips/{id}', { params: { path: { id: deleting.id } } });
    if (response.ok) await load();
    else setError(apiError(body, 'No se ha podido borrar el viaje.'));
    setBusy(false);
    setDeleting(null);
    // La fila (y su menú) ya no existe: el foco pasa al título de la página.
    heading.current?.focus();
  }

  return (
    <PageShell>
      <main className="mx-auto flex max-w-[960px] flex-col gap-5 px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
        <VerifyStrip />
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="font-serif text-3xl leading-tight font-medium text-title outline-none sm:text-[44px]">
              Mis viajes
            </h1>
            {trips !== null && trips.length > 0 ? <p className="mt-1.5 text-sm text-body sm:text-[15px]">{countLabel(trips)}</p> : null}
          </div>
          {trips !== null && trips.length === 0 ? null : (
            <Button variant="primary" size="lg" type="button" onClick={() => setCreating(true)}>
              Nuevo viaje
            </Button>
          )}
        </div>
        <NewTripDialog
          open={creating}
          onClose={() => setCreating(false)}
          // Un viaje recién creado está vacío: lo siguiente es siempre el editor.
          onCreated={(id) => void navigate(`/mis-viajes/${id}/editar`)}
        />
        <Dialog
          open={deleting !== null}
          onClose={() => setDeleting(null)}
          alert
          size="sm"
          title="¿Borrar este viaje?"
          description={deleting === null ? undefined : `«${deleting.title}» se borrará con todo su itinerario. No se puede deshacer.`}
          actions={
            <>
              <Button type="button" onClick={() => setDeleting(null)} data-autofocus>
                Cancelar
              </Button>
              <Button variant="danger" type="button" disabled={busy} onClick={() => void confirmDelete()}>
                Sí, borrar
              </Button>
            </>
          }
        />
        <FormError message={error} />
        {trips === null ? (
          error === null ? <SkeletonList label="Cargando…" /> : null
        ) : trips.length === 0 ? (
          <EmptyTrips onCreate={() => setCreating(true)} />
        ) : (
          <>
            <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
              {TRIP_FILTERS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  // Una entrada de historial por filtro, como en la portada.
                  onClick={() => setParams(new URLSearchParams(writeFilter(params, id)))}
                  className="h-9 cursor-pointer rounded-sm border border-line px-3.5 text-sm font-medium text-secondary hover:bg-white/5 hover:text-title aria-pressed:border-accent/45 aria-pressed:bg-white/7 aria-pressed:text-title"
                >
                  {label}
                </button>
              ))}
            </div>
            {visible.length === 0 ? (
              <p role="status" className="text-sm text-muted">
                {tripFilterEmptyText(filter)}
              </p>
            ) : (
              <ul className="rounded-lg border border-hairline bg-plate">
                {visible.map((trip) => (
                  <TripRow key={trip.id} trip={trip} onDelete={setDeleting} />
                ))}
              </ul>
            )}
          </>
        )}
        {trips === null ? null : <Starters entries={starterEntries(catalogTemplates, trips.length)} onDuplicate={duplicate.request} />}
        {duplicate.dialog}
      </main>
    </PageShell>
  );
}

/** Ruta protegida: sin sesión, al login con el retorno a esta página. */
export function TripsPage() {
  const status = useAuth((s) => s.status);
  const signingOut = useAuth((s) => s.signingOut);
  const location = useLocation();
  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <TripsList />;
}
