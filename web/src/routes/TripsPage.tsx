import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { VerifyStrip } from '@/components/EmailVerification';
import { Field, FormError } from '@/components/Field';
import { LoadingPage } from '@/components/MessagePage';
import { SkeletonList } from '@/components/Skeleton';
import { Button, ButtonLink } from '@/components/Button';
import { PageShell } from '@/components/SiteHeader';
import { inputClass } from '@/lib/fieldClass';
import { useAuth } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';
import { formatDate, kindLabel, stopCountLabel, viewerPath, visibilityLabel, type TripKind, type TripVisibility } from '@/lib/tripList';

type TripSummary = components['schemas']['TripSummary'];

/** Mensaje de una respuesta de error de la API (cuotas incluidas: 409 y 429 traen su título y detalle). */
function apiError(body: unknown, fallback: string): string {
  return problemMessage(parseProblem(body), fallback);
}

function NewTripForm({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TripKind>('JOURNEY');
  const [visibility, setVisibility] = useState<TripVisibility>('PRIVATE');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    <form onSubmit={(e) => void submit(e)} className="plate flex flex-col gap-3 p-4" noValidate aria-label="Nuevo viaje">
      <Field label="Título" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={fields['title']} />
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5 text-sm text-secondary-strong">
          Tipo
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as TripKind)}>
            <option value="JOURNEY">{kindLabel('JOURNEY')}</option>
            <option value="TEMPLATE">{kindLabel('TEMPLATE')}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-secondary-strong">
          Visibilidad
          <select className={inputClass} value={visibility} onChange={(e) => setVisibility(e.target.value as TripVisibility)}>
            <option value="PRIVATE">{visibilityLabel('PRIVATE')}</option>
            <option value="LINK">{visibilityLabel('LINK')}</option>
            <option value="PUBLIC">{visibilityLabel('PUBLIC')}</option>
          </select>
        </label>
      </div>
      <FormError message={error} />
      <div className="flex gap-3">
        <Button variant="primary" type="submit" disabled={busy}>
          Crear viaje
        </Button>
        <Button type="button" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function TripRow({ trip, onDelete }: { trip: TripSummary; onDelete: (id: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const href = viewerPath(trip);
  return (
    <li className="plate flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-xl text-title">
          {href === null ? (
            trip.title
          ) : (
            <Link to={href} className="underline">
              {trip.title}
            </Link>
          )}
        </h2>
        <p className="text-sm text-secondary">
          {kindLabel(trip.kind)} · {visibilityLabel(trip.visibility)}
          {trip.startDate === null ? '' : ` · ${formatDate(trip.startDate)}`} · {stopCountLabel(trip.stopCount)} · actualizado{' '}
          {formatDate(trip.updatedAt)}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <ButtonLink variant="ghost" size="sm" to={`/mis-viajes/${trip.id}/ver`} aria-label={`Ver ${trip.title}`}>
          Ver
        </ButtonLink>
        <ButtonLink variant="ghost" size="sm" to={`/mis-viajes/${trip.id}/editar`} aria-label={`Editar ${trip.title}`}>
          Editar
        </ButtonLink>
        {confirming ? (
          <div className="flex items-center gap-3" role="group" aria-label={`Borrar ${trip.title}`}>
            <span className="text-sm text-body">¿Borrar este viaje?</span>
            <Button size="sm" variant="danger" type="button" onClick={() => void onDelete(trip.id)}>
              Sí, borrar
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setConfirming(false)}>
              No
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="danger" type="button" onClick={() => setConfirming(true)} aria-label={`Borrar ${trip.title}`}>
            Borrar
          </Button>
        )}
      </div>
    </li>
  );
}

function TripsList() {
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  // «Nuevo viaje» de la cabecera llega con `?nuevo=1`: abre el alta y deja la URL limpia.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.has('nuevo')) return;
    setCreating(true);
    setParams({}, { replace: true });
  }, [params, setParams]);

  const load = useCallback(async () => {
    const { data, error: body } = await api.GET('/api/v1/trips', { params: { query: { size: 100 } } });
    if (data === undefined) setError(apiError(body, 'No se han podido cargar tus viajes.'));
    else setTrips(data.items);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string): Promise<void> {
    setError(null);
    const { response, error: body } = await api.DELETE('/api/v1/trips/{id}', { params: { path: { id } } });
    if (response.ok) await load();
    else setError(apiError(body, 'No se ha podido borrar el viaje.'));
  }

  return (
    <PageShell>
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-6 pt-6 pb-16">
        <VerifyStrip />
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-serif text-3xl font-medium text-title">Mis viajes</h1>
          {creating ? null : (
            <Button variant="primary" type="button" onClick={() => setCreating(true)}>
              Nuevo viaje
            </Button>
          )}
        </div>
        {creating ? (
          <NewTripForm
            onCancel={() => setCreating(false)}
            // Un viaje recién creado está vacío: lo siguiente es siempre el editor.
            onCreated={(id) => void navigate(`/mis-viajes/${id}/editar`)}
          />
        ) : null}
        <FormError message={error} />
        {trips === null ? (
          error === null ? <SkeletonList label="Cargando…" /> : null
        ) : trips.length === 0 ? (
          <p className="text-body">Aún no tienes viajes.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {trips.map((trip) => (
              <TripRow key={trip.id} trip={trip} onDelete={remove} />
            ))}
          </ul>
        )}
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
