import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { AuthShell } from '@/components/AuthShell';
import { login, register } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';

export function RegisterPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const result = await register(email, password);
    if (!result.ok) {
      setBusy(false);
      const problem = parseProblem(result.body);
      setFields(problem.fields);
      if (Object.keys(problem.fields).length === 0) {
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
      void navigate('/mis-viajes', { replace: true });
      return;
    }
    setBusy(false);
    setCreated(true);
  }

  return (
    <AuthShell title="Crear cuenta">
      {created ? (
        <p role="status" className="text-body">
          Cuenta creada, ya puedes entrar.{' '}
          <Link to="/login" className="text-accent underline">
            Ir a entrar
          </Link>
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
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
            label="Contraseña (de 10 a 128 caracteres)"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fields['password']}
          />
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
        </form>
      )}
      <p className="text-sm text-body">
        ¿Ya tienes cuenta?{' '}
        <Link to="/login" className="text-accent underline">
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
