import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api } from '@/api/client';
import { Notice } from '@/components/EmailVerification';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { AuthShell } from '@/components/AuthShell';
import { buttonClasses } from '@/lib/buttonClass';
import { login, useAuth } from '@/lib/auth';
import { loadPendingToken } from '@/lib/emailVerification';
import { oauthErrorMessage, parseProblem, problemMessage, safeNext } from '@/lib/problem';

/** Si el servidor tiene Google configurado. Un fallo de red equivale a que no lo está. */
function useGoogleEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api
      .GET('/api/v1/auth/providers')
      .then(({ data }) => {
        if (!cancelled) setEnabled(data?.google === true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return enabled;
}

export function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const status = useAuth((s) => s.status);
  const navigate = useNavigate();
  const google = useGoogleEnabled();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(oauthErrorMessage(params.get('error')));
  const [busy, setBusy] = useState(false);
  // Se llegó desde un enlace de confirmación sin sesión: al entrar se reintenta con el mismo token.
  const [confirming] = useState(() => next === '/verificar-email' && loadPendingToken(sessionStorage, Date.now()) !== null);

  if (status === 'authenticated' && !busy) return <Navigate to={next} replace />;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await login(email, password);
    if (result.ok) {
      void navigate(next, { replace: true });
      return;
    }
    setBusy(false);
    setError(
      result.status === 401 || result.status === 400
        ? 'Correo o contraseña incorrectos.'
        : problemMessage(parseProblem(result.body), 'No se ha podido entrar. Inténtalo de nuevo.'),
    );
  }

  return (
    <AuthShell title="Entrar">
      <p className="-mt-2 text-body">Sigue donde lo dejaste.</p>
      {confirming ? (
        <Notice tone="info" title="Entra para confirmar tu correo">
          Al entrar lo confirmamos con el mismo enlace.
        </Notice>
      ) : null}
      {google ? (
        <>
          {/* Navegación completa: el flujo OIDC redirige entre dominios y termina en /auth/callback. */}
          <a href="/oauth2/authorization/google" className={buttonClasses('secondary', 'lg')}>
            Continuar con Google
          </a>
          {/* La primera vez, Google crea la cuenta sin pasar por el registro. */}
          <p className="text-sm text-muted">
            Si es tu primera vez, se crea una cuenta: aceptas las{' '}
            <Link to="/condiciones" className="text-accent underline">
              condiciones de uso
            </Link>{' '}
            y tus datos se tratan como explica la{' '}
            <Link to="/privacidad" className="text-accent underline">
              política de privacidad
            </Link>
            .
          </p>
          <div className="flex items-center gap-3 text-sm text-muted" aria-hidden="true">
            <span className="h-px flex-1 bg-hairline" />o con tu correo<span className="h-px flex-1 bg-hairline" />
          </div>
        </>
      ) : null}
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <Field label="Correo" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="-mt-1 text-sm">
          <Link to="/recuperar-contrasena" className="text-accent underline">
            ¿Olvidaste la contraseña?
          </Link>
        </p>
        <FormError message={error} />
        <Button variant="primary" size="lg" type="submit" disabled={busy}>
          Entrar
        </Button>
      </form>
      <p className="text-sm text-body">
        ¿No tienes cuenta?{' '}
        <Link to="/registro" className="text-accent underline">
          Crear una
        </Link>
      </p>
    </AuthShell>
  );
}
