import { type FormEvent, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { exportMyData } from '@/api/account';
import { Field, FormError } from '@/components/Field';
import { LoadingPage } from '@/components/MessagePage';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { ConnectedAssistants } from '@/components/ConnectedAssistants';
import { PageShell } from '@/components/SiteHeader';
import { EXPORT_FILENAME, emailMatches } from '@/lib/accountDeletion';
import { deleteAccount, useAuth } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';
import { useProviders } from '@/lib/providers';

const CARD = 'flex flex-col gap-3 rounded-lg border border-hairline bg-plate p-5 sm:p-6';

function download(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = EXPORT_FILENAME;
  link.click();
  URL.revokeObjectURL(url);
}

function Details({ email, verified }: { email: string; verified: boolean }) {
  return (
    <section aria-labelledby="details-title" className={CARD}>
      <h2 id="details-title" className="font-serif text-xl text-title">
        Datos de la cuenta
      </h2>
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <dt className="text-sm text-muted">Correo</dt>
        <dd className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-2 text-title">
          <span className="min-w-0 break-all">{email}</span>
          {verified ? <Chip tone="ok">Verificado</Chip> : <Chip tone="warn">Sin verificar</Chip>}
        </dd>
      </dl>
    </section>
  );
}

function Export() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(): Promise<void> {
    setBusy(true);
    setError(null);
    const blob = await exportMyData();
    setBusy(false);
    if (blob === null) setError('No se han podido descargar los datos. Inténtalo de nuevo.');
    else download(blob);
  }

  return (
    <section aria-labelledby="export-title" className={CARD}>
      <h2 id="export-title" className="font-serif text-xl text-title">
        Descargar mis datos
      </h2>
      <p className="text-body">Un fichero JSON con tu cuenta, tus viajes con sus rutas y los datos de tus fotos (incluida la posición GPS del original, que no se publica).</p>
      <div>
        <Button type="button" disabled={busy} onClick={() => void run()}>
          {busy ? 'Preparando…' : 'Descargar'}
        </Button>
      </div>
      <FormError message={error} />
    </section>
  );
}

function Delete({ email }: { email: string }) {
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await deleteAccount(typed.trim(), password);
    if (result.ok) {
      void navigate('/', { replace: true });
      return;
    }
    setBusy(false);
    setError(problemMessage(parseProblem(result.body), 'No se ha podido borrar la cuenta. Inténtalo de nuevo.'));
  }

  return (
    <section aria-labelledby="delete-title" className={`${CARD} border-error/40`}>
      <h2 id="delete-title" className="font-serif text-xl text-title">
        Borrar mi cuenta
      </h2>
      <p className="text-body">
        Se borran tu cuenta, todos tus viajes (también los de la papelera), los enlaces que hayas compartido y tus fotos. No se puede deshacer. Si quieres conservar algo, descarga antes tus datos.
      </p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate aria-label="Borrar la cuenta">
        <Field label={`Escribe tu correo (${email}) para confirmar`} type="email" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Field label="Contraseña (si tu cuenta tiene una)" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <FormError message={error} />
        <div>
          <Button variant="danger" type="submit" className="h-auto! min-h-10 max-w-full py-1 whitespace-normal!" disabled={busy || !emailMatches(typed, email)}>
            Borrar la cuenta para siempre
          </Button>
        </div>
      </form>
    </section>
  );
}

export function AccountPage() {
  const location = useLocation();
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const signingOut = useAuth((s) => s.signingOut);
  const providers = useProviders();
  const heading = useRef<HTMLHeadingElement>(null);

  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous' || user === null) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return (
    <PageShell>
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 pt-10 pb-16">
        <h1 ref={heading} tabIndex={-1} className="font-serif text-4xl leading-tight font-medium text-title outline-none">
          Mi cuenta
        </h1>
        <Details email={user.email} verified={user.emailVerified} />
        {providers === null ? null : (
          <ConnectedAssistants className={CARD} enabled={providers.mcp} onEmptied={() => heading.current?.focus()} />
        )}
        <Export />
        <Delete email={user.email} />
      </main>
    </PageShell>
  );
}
