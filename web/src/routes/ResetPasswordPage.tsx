import { useEffect, useState, type FormEvent } from 'react';
import { confirmPasswordReset } from '@/api/emailVerification';
import { clearLocalSession } from '@/lib/auth';
import { Notice } from '@/components/EmailVerification';
import { Field, FormError } from '@/components/Field';
import { Button, ButtonLink } from '@/components/Button';
import { AuthShell } from '@/components/AuthShell';
import { passwordProblem, resetOutcome, tokenFromSearch } from '@/lib/emailVerification';
import { parseProblem } from '@/lib/problem';

type Phase = 'form' | 'done' | 'invalid-token';

export function ResetPasswordPage() {
  // El token se lee una vez, al montar, y se quita de la URL al momento (historial y logs).
  const [token] = useState(() => tokenFromSearch(window.location.search));
  const [phase, setPhase] = useState<Phase>(token === null ? 'invalid-token' : 'form');
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const local = passwordProblem(password);
    setFieldError(local ?? undefined);
    setError(null);
    if (local !== null || token === null) return;
    setBusy(true);
    const { status, body } = await confirmPasswordReset(token, password);
    setBusy(false);
    const outcome = resetOutcome(status, body);
    if (outcome === 'done') {
      // La API revoca todas las sesiones, también la de esta pestaña: sin esto «Entrar» rebotaría a /mis-viajes.
      clearLocalSession();
      setPhase('done');
    }
    else if (outcome === 'invalid-token') setPhase('invalid-token');
    else if (outcome === 'invalid-password') setFieldError(parseProblem(body).fields['password'] ?? 'La contraseña no es válida.');
    else setError(outcome === 'limited' ? 'Demasiados intentos. Espera un rato y vuelve a intentarlo.' : 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.');
  }

  if (phase === 'done') {
    return (
      <AuthShell title="Contraseña cambiada">
        <Notice tone="ok" title="Ya puedes entrar">
          Usa la contraseña nueva. Hemos cerrado todas tus sesiones.
        </Notice>
        <ButtonLink variant="primary" size="lg" to="/login">
          Entrar
        </ButtonLink>
      </AuthShell>
    );
  }
  if (phase === 'invalid-token') {
    return (
      <AuthShell title="Este enlace ya no vale">
        <Notice tone="warn" title="Caducó o ya se usó">
          Los enlaces para cambiar la contraseña duran 1 hora y solo sirven una vez.
        </Notice>
        <ButtonLink variant="primary" size="lg" to="/recuperar-contrasena">
          Pedir un enlace nuevo
        </ButtonLink>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Nueva contraseña">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <Field
          label="Contraseña nueva (de 10 a 128 caracteres)"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldError}
        />
        <FormError message={error} />
        <Button variant="primary" size="lg" type="submit" disabled={busy}>
          Cambiar contraseña
        </Button>
      </form>
      <p className="text-sm text-secondary">Al cambiarla se cerrará tu sesión en todos los dispositivos.</p>
    </AuthShell>
  );
}
