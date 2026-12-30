import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { FormError } from '@/components/Field';
import { LoadingPage } from '@/components/MessagePage';
import { SkeletonList } from '@/components/Skeleton';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Dialog } from '@/components/Dialog';
import { PageShell } from '@/components/SiteHeader';
import { userAction } from '@/lib/admin';
import { useAuth } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';
import { formatDate, visibilityLabel, visibilityTone } from '@/lib/tripList';

type AdminUser = components['schemas']['AdminUser'];
type PublishedTrip = components['schemas']['PublishedTrip'];

const FAILED = 'No se ha podido hacer. Inténtalo de nuevo.';

const CARD = 'flex min-w-0 flex-col gap-3 rounded-lg border border-hairline bg-plate p-5 sm:p-6';
const TH = 'px-3 py-2 text-left font-mono text-[11px] leading-none font-medium tracking-wider text-muted uppercase';
const TD = 'px-3 py-3 align-middle';

/** Tabla con desplazamiento horizontal propio: en móvil la página no se ensancha. */
function DataTable({ labelledBy, columns, children }: { labelledBy: string; columns: string[]; children: ReactNode }) {
  return (
    <div className="relative -mx-1 overflow-x-auto" tabIndex={0} role="region" aria-labelledby={labelledBy}>
      <table aria-labelledby={labelledBy} className="w-full min-w-[40rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-hairline">
            {columns.map((column) => (
              <th key={column} scope="col" className={TH}>
                {column}
              </th>
            ))}
            <th scope="col" className={TH}>
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline">{children}</tbody>
      </table>
    </div>
  );
}

/** Lo que se confirma antes de hacerlo: despublicar y desactivar. */
interface Pending {
  title: string;
  description: string;
  confirm: string;
  run: () => Promise<void>;
}

function PublishedTrips({ onError, onConfirm }: { onError: (message: string | null) => void; onConfirm: (pending: Pending) => void }) {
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
    <section aria-labelledby="published-title" className={CARD}>
      <h2 id="published-title" className="font-serif text-xl text-title">
        Viajes publicados
      </h2>
      {trips === null ? <SkeletonList label="Cargando…" rows={2} /> : null}
      {trips?.length === 0 ? <p className="text-body">No hay ninguno.</p> : null}
      {trips !== null && trips.length > 0 ? (
        <DataTable labelledBy="published-title" columns={['Título', 'Visibilidad', 'Destacado', 'Actualizado']}>
          {trips.map((trip) => (
            <tr key={trip.id}>
              <th scope="row" className={`${TD} max-w-[18rem] text-left font-medium break-words text-title`}>
                {trip.title}
                {trip.idea && <span className="mt-1 block font-semibold text-warn">Idea de viaje</span>}
              </th>
              <td className={TD}>
                <Chip tone={visibilityTone(trip.visibility)}>{visibilityLabel(trip.visibility)}</Chip>
              </td>
              <td className={TD}>{trip.featured ? <Chip tone="ok">Destacado</Chip> : <span className="text-muted">No</span>}</td>
              <td className={`${TD} whitespace-nowrap text-body`}>{formatDate(trip.updatedAt)}</td>
              <td className={`${TD} text-right`}>
                <Button
                  size="sm"
                  aria-label={`Despublicar ${trip.title}`}
                  onClick={() =>
                    onConfirm({
                      title: '¿Despublicar este viaje?',
                      description: `«${trip.title}» pasará a privado y saldrá del catálogo.`,
                      confirm: 'Sí, despublicar',
                      run: () => unpublish(trip.id),
                    })
                  }
                >
                  Despublicar
                </Button>
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </section>
  );
}

function Users({ selfId, onError, onConfirm }: { selfId: string; onError: (message: string | null) => void; onConfirm: (pending: Pending) => void }) {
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

  function ask(user: AdminUser): void {
    // Reactivar no destruye nada: solo desactivar pide confirmación.
    if (userAction(user).action === 'enable') void change(user);
    else
      onConfirm({
        title: '¿Desactivar esta cuenta?',
        description: `${user.email} no podrá entrar y lo que tuviera publicado pasará a privado.`,
        confirm: 'Sí, desactivar',
        run: () => change(user),
      });
  }

  return (
    <section aria-labelledby="users-title" className={CARD}>
      <h2 id="users-title" className="font-serif text-xl text-title">
        Cuentas
      </h2>
      {users === null ? <SkeletonList label="Cargando…" rows={2} /> : null}
      {users !== null ? (
        <DataTable labelledBy="users-title" columns={['Correo', 'Rol', 'Verificada', 'Estado', 'Alta']}>
          {users.map((user) => (
            <tr key={user.id}>
              <th scope="row" className={`${TD} max-w-[18rem] text-left font-medium break-all text-title`}>
                {user.email}
              </th>
              <td className={`${TD} text-body`}>{user.role === 'ADMIN' ? 'Administrador' : 'Usuario'}</td>
              <td className={TD}>{user.emailVerified ? <Chip tone="ok">Sí</Chip> : <Chip tone="warn">Pendiente</Chip>}</td>
              <td className={TD}>{user.disabled ? <Chip>Desactivada</Chip> : <Chip tone="ok">Activa</Chip>}</td>
              <td className={`${TD} whitespace-nowrap text-body`}>{formatDate(user.createdAt)}</td>
              <td className={`${TD} text-right`}>
                {user.id === selfId ? null : (
                  <Button size="sm" variant={user.disabled ? 'secondary' : 'danger'} aria-label={`${userAction(user).label} ${user.email}`} onClick={() => ask(user)}>
                    {userAction(user).label}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </section>
  );
}

export function AdminPage() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const signingOut = useAuth((s) => s.signingOut);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(): Promise<void> {
    if (pending === null) return;
    setBusy(true);
    await pending.run();
    setBusy(false);
    setPending(null);
  }

  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous' || user === null) return <Navigate to="/login?next=%2Fadmin" replace />;
  if (!user.roles.includes('ADMIN')) return <Navigate to="/mis-viajes" replace />;
  return (
    <PageShell>
      <main className="mx-auto flex max-w-5xl min-w-0 flex-col gap-6 px-6 pt-10 pb-16">
        <h1 className="font-serif text-4xl leading-tight font-medium text-title">Administración</h1>
        <p className="text-body">
          Desactivar una cuenta le impide entrar y pasa a privado lo que tuviera publicado. Despublicar un viaje lo pasa a privado y lo quita del catálogo.
        </p>
        <FormError message={error} />
        <PublishedTrips onError={setError} onConfirm={setPending} />
        <Users selfId={user.id} onError={setError} onConfirm={setPending} />
        <Dialog
          open={pending !== null}
          onClose={() => setPending(null)}
          alert
          size="sm"
          title={pending?.title ?? ''}
          description={pending?.description}
          actions={
            <>
              <Button type="button" onClick={() => setPending(null)} data-autofocus>
                Cancelar
              </Button>
              <Button variant="danger" type="button" disabled={busy} onClick={() => void confirm()}>
                {pending?.confirm}
              </Button>
            </>
          }
        />
      </main>
    </PageShell>
  );
}
