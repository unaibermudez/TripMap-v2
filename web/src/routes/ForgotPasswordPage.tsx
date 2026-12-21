import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { requestPasswordReset } from '@/api/emailVerification';
import { Notice } from '@/components/EmailVerification';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { AuthShell } from '@/components/AuthShell';
import { parseProblem } from '@/lib/problem';

type Phase = 'form' | 'sent';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState<Phase>('form');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setFieldError(undefined);
    if (email.trim() === '') {
      setFieldError('Escribe el correo de tu cuenta.');
      return;
    }
    setBusy(true);
    const { status, body } = await requestPasswordReset(email.trim());
    setBusy(false);
    // El 202 es el mismo exista o no la cuenta (y sea o no solo de Google): nunca se dice cuál es.
    if (status === 202) setPhase('sent');
    else if (status === 429) {
      setLimited(true);
      setError('Has pedido demasiados enlaces. Espera un rato y vuelve a intentarlo.');
    } else if (status === 400 && parseProblem(body).fields['email'] !== undefined) setFieldError(parseProblem(body).fields['email']);
    else setError('No se ha podido enviar el enlace. Inténtalo de nuevo.');
  }

  return (
    <AuthShell title={phase === 'sent' ? 'Revisa tu correo' : 'Recuperar la contraseña'}>
      {phase === 'sent' ? (
        <>
          <Notice tone="ok" title="Enlace enviado">
            Si hay una cuenta con ese correo, te hemos enviado un enlace para cambiar la contraseña. Caduca en 1 hora.
          </Notice>
          <p className="text-sm text-body">Puede tardar unos minutos. Mira también en el correo no deseado.</p>
        </>
      ) : (
        <>
          <p className="text-body">Escribe el correo de tu cuenta y te enviaremos un enlace para elegir una contraseña nueva.</p>
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
            <Field
              label="Correo"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setLimited(false);
              }}
              error={fieldError}
            />
            <FormError message={error} />
            <Button variant="primary" size="lg" type="submit" disabled={busy || limited}>
              Enviar enlace
            </Button>
          </form>
        </>
      )}
      <p className="text-sm text-body">
        <Link to="/login" className="text-accent underline">
          Volver a entrar
        </Link>
      </p>
    </AuthShell>
  );
}
