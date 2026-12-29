import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Field, FormError } from '@/components/Field';
import { Button, ButtonLink } from '@/components/Button';
import { AuthShell } from '@/components/AuthShell';
import { ProfileFields } from '@/components/ProfileFields';
import { buttonClasses } from '@/lib/buttonClass';
import { rememberNext } from '@/lib/intent';
import { profileFieldErrors } from '@/lib/profile';
import { useFocusFirstError } from '@/lib/useFocusFirstError';
import { login, register } from '@/lib/auth';
import { parseProblem, problemMessage, safeNext } from '@/lib/problem';
import { useProviders } from '@/lib/providers';

export function RegisterPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get('next');
  const loginHref = asked === null ? '/login' : `/login?next=${encodeURIComponent(safeNext(asked))}`;
  const providers = useProviders();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, fields);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const result = await register({ email, password, username, displayName });
    if (!result.ok) {
      setBusy(false);
      const problem = parseProblem(result.body);
      const invalid = profileFieldErrors(result.body);
      setFields(invalid);
      if (Object.keys(invalid).length === 0) {
        setError(
          result.status === 403
            ? problemMessage(problem, 'El registro está cerrado por ahora.')
            : problemMessage(problem, 'No se ha podido crear la cuenta. Inténtalo de nuevo.'),
        );
      }
      return;
    }
    // El 202 es igual si el email ya existía, así que no se puede decir «cuenta nueva». Se intenta
    // entrar con esas credenciales: si valen, directo a la app; si no, el mismo aviso neutro.
    const session = await login(email, password);
    if (session.ok) {
      void navigate(safeNext(asked), { replace: true });
      return;
    }
    setBusy(false);
    setCreated(true);
  }

  // Antes de pedir ningún dato se sabe si se puede crear la cuenta.
  if (providers?.registration !== true) {
    return (
      <AuthShell title="Crear cuenta">
        {providers === null ? (
          <p role="status" className="text-body">
            Un momento…
          </p>
        ) : (
          <>
            <p className="text-body">Ahora mismo no se pueden crear cuentas.</p>
            <ButtonLink to="/#catalogo" variant="primary" size="lg">
              Ver viajes e itinerarios
            </ButtonLink>
            <p className="text-sm text-body">
              ¿Ya tienes cuenta?{' '}
              <Link to={loginHref} className="text-accent underline">
                Entrar
              </Link>
            </p>
          </>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Crear cuenta">
      {created ? (
        <p role="status" className="text-body">
          Cuenta creada, ya puedes entrar.{' '}
          <Link to={loginHref} className="text-accent underline">
            Ir a entrar
          </Link>
        </p>
      ) : (
        <form ref={form} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
          <ProfileFields displayName={displayName} username={username} onDisplayName={setDisplayName} onUsername={setUsername} errors={fields} />
          <Field
            label="Correo"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fields['email']}
          />
          <Field
            label="Contraseña"
            hint="De 10 a 128 caracteres."
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fields['password']}
          />
          <p className="text-sm text-muted">Tu nombre y tu usuario son públicos. El correo no lo ve nadie.</p>
          <p className="text-sm text-muted">
            Al crear la cuenta aceptas las{' '}
            <Link to="/condiciones" className="text-accent underline">
              condiciones de uso
            </Link>{' '}
            y tus datos se tratan como explica la{' '}
            <Link to="/privacidad" className="text-accent underline">
              política de privacidad
            </Link>
            .
          </p>
          <FormError message={error} />
          <Button variant="primary" size="lg" type="submit" disabled={busy}>
            Crear cuenta
          </Button>
          {providers.google ? (
            <a href="/oauth2/authorization/google" onClick={() => rememberNext(safeNext(asked))} className={buttonClasses('secondary', 'lg')}>
              Entrar con Google
            </a>
          ) : null}
        </form>
      )}
      <p className="text-sm text-body">
        ¿Ya tienes cuenta?{' '}
        <Link to={loginHref} className="text-accent underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
