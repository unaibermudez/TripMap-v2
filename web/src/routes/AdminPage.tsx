import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { FormError } from '@/components/Field';
import { LoadingPage } from '@/components/MessagePage';
import { SkeletonList } from '@/components/Skeleton';
import { Button } from '@/components/Button';
import { PageShell } from '@/components/SiteHeader';
import { publishedTripLine, userAction } from '@/lib/admin';
import { useAuth } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';
import { formatDate } from '@/lib/tripList';

type AdminUser = components['schemas']['AdminUser'];
type PublishedTrip = components['schemas']['PublishedTrip'];

const FAILED = 'No se ha podido hacer. Inténtalo de nuevo.';

function PublishedTrips({ onError }: { onError: (message: string | null) => void }) {
  const [trips, setTrips] = useState<PublishedTrip[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await api.GET('/api/v1/admin/trips', { params: { query: { size: 100 } } });
    if (data === undefined) onError('No se han podido leer los viajes publicados.');
    else setTrips(data.items);
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function unpublish(id: string): Promise<void> {
    onError(null);
    const { response, error } = await api.POST('/api/v1/admin/trips/{id}/unpublish', { params: { path: { id } } });
    if (response.status === 204) await load();
    else onError(problemMessage(parseProblem(error), FAILED));
  }

  return (
    <section aria-labelledby="published-title" className="plate flex flex-col gap-3 p-5">
      <h2 id="published-title" className="font-serif text-xl text-title">
        Viajes publicados
      </h2>
      {trips === null ? <SkeletonList label="Cargando…" rows={2} /> : null}
      {trips?.length === 0 ? <p className="text-body">No hay ninguno.</p> : null}
      <ul className="flex flex-col gap-2">
        {trips?.map((trip) => (
          <li key={trip.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="text-title">{trip.title}</span>
              <span className="text-sm text-body">{publishedTripLine(trip)}</span>
            </span>
            <Button type="button" aria-label={`Despublicar ${trip.title}`} onClick={() => void unpublish(trip.id)}>
              Despublicar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Users({ selfId, onError }: { selfId: string; onError: (message: string | null) => void }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await api.GET('/api/v1/admin/users', { params: { query: { size: 100 } } });
    if (data === undefined) onError('No se han podido leer las cuentas.');
    else setUsers(data.items);
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(user: AdminUser): Promise<void> {
    onError(null);
    const params = { params: { path: { id: user.id } } };
    const { response, error } =
      userAction(user).action === 'enable' ? await api.POST('/api/v1/admin/users/{id}/enable', params) : await api.POST('/api/v1/admin/users/{id}/disable', params);
    if (response.status === 204) await load();
    else onError(problemMessage(parseProblem(error), FAILED));
  }

  return (
    <section aria-labelledby="users-title" className="plate flex flex-col gap-3 p-5">
      <h2 id="users-title" className="font-serif text-xl text-title">
        Cuentas
      </h2>
      {users === null ? <SkeletonList label="Cargando…" rows={2} /> : null}
      <ul className="flex flex-col gap-2">
        {users?.map((user) => (
          <li key={user.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-title">{user.email}</span>
              <span className="text-sm text-body">
                {user.role === 'ADMIN' ? 'Administrador · ' : ''}
                {user.disabled ? 'Desactivada · ' : ''}
                {formatDate(user.createdAt)}
              </span>
            </span>
            {user.id === selfId ? null : (
              <Button type="button" aria-label={`${userAction(user).label} ${user.email}`} onClick={() => void change(user)}>
                {userAction(user).label}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminPage() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const signingOut = useAuth((s) => s.signingOut);
  const [error, setError] = useState<string | null>(null);

  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous' || user === null) return <Navigate to="/login?next=%2Fadmin" replace />;
  if (!user.roles.includes('ADMIN')) return <Navigate to="/mis-viajes" replace />;
  return (
    <PageShell>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 pt-10 pb-16">
        <h1 className="font-serif text-3xl font-medium text-title">Administración</h1>
        <p className="text-body">
          Desactivar una cuenta le impide entrar y pasa a privado lo que tuviera publicado. Despublicar un viaje lo pasa a privado y lo quita del catálogo.
        </p>
        <FormError message={error} />
        <PublishedTrips onError={setError} />
        <Users selfId={user.id} onError={setError} />
      </main>
    </PageShell>
  );
}
