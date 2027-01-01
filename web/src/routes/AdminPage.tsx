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
import { fetchAllTrips, PAGE_SIZE } from '@/lib/publicTrips';
import { formatDate, visibilityLabel, visibilityTone } from '@/lib/tripList';

type AdminUser = components['schemas']['AdminUser'];
type PublishedTrip = components['schemas']['PublishedTrip'];
/** `null`: aún no se ha leído. */
type Loaded<T> = T[] | 'failed' | null;

/** Lo que se ve si falla una lectura: lo que ya hubiera o nada, pero no «Cargando…». */
const afterFailure = <T,>(shown: Loaded<T>): Loaded<T> => shown ?? 'failed';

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

/** Lo que se confirma antes de hacerlo: retirar y desactivar. */
interface Pending {
  title: string;
  description: string;
  confirm: string;
  run: () => Promise<void>;
}

/** Los publicados, para retirarlos, y los retirados, para permitir que su dueño los vuelva a publicar. */
function AdminTrips({ onError, onConfirm }: { onError: (message: string | null) => void; onConfirm: (pending: Pending) => void }) {
  const [published, setPublished] = useState<Loaded<PublishedTrip>>(null);
  const [withdrawn, setWithdrawn] = useState<Loaded<PublishedTrip>>(null);

  const load = useCallback(async () => {
    const list = (onlyWithdrawn: boolean) =>
      fetchAllTrips(async (page) => {
        const { data } = await api.GET('/api/v1/admin/trips', { params: { query: { page, size: PAGE_SIZE, withdrawn: onlyWithdrawn } } });
        return data;
        // Sin red, `api.GET` lanza.
      }).catch(() => null);
    const [all, taken] = await Promise.all([list(false), list(true)]);
    if (all === null) {
      onError('No se han podido leer los viajes publicados.');
      setPublished(afterFailure);
    } else setPublished(all);
    if (taken === null) {
      onError('No se han podido leer los viajes retirados.');
      setWithdrawn(afterFailure);
    } else setWithdrawn(taken);
  }, [onError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(id: string, allow: boolean): Promise<void> {
    onError(null);
    const params = { params: { path: { id } } };
    const { response, error } = allow
      ? await api.POST('/api/v1/admin/trips/{id}/allow-publishing', params)
      : await api.POST('/api/v1/admin/trips/{id}/unpublish', params);
    if (response.status === 204) await load();
    else onError(problemMessage(parseProblem(error), FAILED));
  }

  return (
    <>
      <TripsSection id="published-title" title="Viajes publicados" trips={published} columns={['Título', 'Visibilidad', 'Destacado', 'Actualizado']}>
        {(trip) => (
          <>
            <td className={TD}>
              <Chip tone={visibilityTone(trip.visibility)}>{visibilityLabel(trip.visibility)}</Chip>
            </td>
            <td className={TD}>{trip.featured ? <Chip tone="ok">Destacado</Chip> : <span className="text-muted">No</span>}</td>
            <td className={`${TD} whitespace-nowrap text-body`}>{formatDate(trip.updatedAt)}</td>
            <td className={`${TD} text-right`}>
              <Button
                size="sm"
                aria-label={`Retirar ${trip.title}`}
                onClick={() =>
                  onConfirm({
                    title: '¿Retirar este viaje?',
                    description: `«${trip.title}» pasará a privado y saldrá del catálogo. Su dueño no podrá volver a publicarlo hasta que lo permitas.`,
                    confirm: 'Sí, retirar',
                    run: () => change(trip.id, false),
                  })
                }
              >
                Retirar
              </Button>
            </td>
          </>
        )}
      </TripsSection>
      <TripsSection id="withdrawn-title" title="Viajes retirados" trips={withdrawn} columns={['Título', 'Retirado']}>
        {(trip) => (
          <>
            <td className={`${TD} whitespace-nowrap text-body`}>{formatDate(trip.withdrawnAt ?? '')}</td>
            <td className={`${TD} text-right`}>
              {/* No publica nada: sin confirmación. */}
              <Button size="sm" aria-label={`Permitir publicar ${trip.title}`} onClick={() => void change(trip.id, true)}>
                Permitir publicar
              </Button>
            </td>
          </>
        )}
      </TripsSection>
    </>
  );
}

interface TripsSectionProps {
  id: string;
  title: string;
  trips: Loaded<PublishedTrip>;
  columns: string[];
  /** Las celdas de cada viaje después del título. */
  children: (trip: PublishedTrip) => ReactNode;
}

function TripsSection({ id, title, trips, columns, children }: TripsSectionProps) {
  return (
    <section aria-labelledby={id} className={CARD}>
      <h2 id={id} className="font-serif text-xl text-title">
        {title}
      </h2>
      {trips === null ? <SkeletonList label="Cargando…" rows={2} /> : null}
      {trips?.length === 0 ? <p className="text-body">No hay ninguno.</p> : null}
      {Array.isArray(trips) && trips.length > 0 ? (
        <DataTable labelledBy={id} columns={columns}>
          {trips.map((trip) => (
            <tr key={trip.id}>
              <th scope="row" className={`${TD} max-w-[18rem] text-left font-medium break-words text-title`}>
                {trip.title}
                {trip.idea && <span className="mt-1 block font-semibold text-warn">Idea de viaje</span>}
              </th>
              {children(trip)}
            </tr>
          ))}
        </DataTable>
      ) : null}
    </section>
  );
}

function Users({ selfId, onError, onConfirm }: { selfId: string; onError: (message: string | null) => void; onConfirm: (pending: Pending) => void }) {
  const [users, setUsers] = useState<Loaded<AdminUser>>(null);

  const load = useCallback(async () => {
    const result = await api.GET('/api/v1/admin/users', { params: { query: { size: 100 } } }).catch(() => null);
    if (result?.data === undefined) {
      onError('No se han podido leer las cuentas.');
      setUsers(afterFailure);
    } else setUsers(result.data.items);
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
      {Array.isArray(users) ? (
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
          Desactivar una cuenta le impide entrar y pasa a privado lo que tuviera publicado. Retirar un viaje lo pasa a privado y lo quita del catálogo, y su dueño no puede volver a publicarlo hasta que lo permitas.
        </p>
        <FormError message={error} />
        <AdminTrips onError={setError} onConfirm={setPending} />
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
