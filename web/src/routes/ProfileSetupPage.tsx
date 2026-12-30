import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/Button';
import { FormError } from '@/components/Field';
import { FormPage } from '@/components/FormPage';
import { ProfileFields } from '@/components/ProfileFields';
import { beginSignOut, updateProfile } from '@/lib/auth';
import { parseProblem, problemMessage } from '@/lib/problem';
import { profileFieldErrors } from '@/lib/profile';
import { useFocusFirstError } from '@/lib/useFocusFirstError';

/**
 * La primera entrada de una cuenta sin @usuario. Se pinta en la misma dirección a la que se iba, así
 * que al guardar aparece esa página con su `next` y su intención de copia intactos.
 */
export function ProfileSetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstError(form, fields);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    // Si sale bien, el usuario ya tiene nombre y esta pantalla se desmonta.
    const result = await updateProfile({ displayName, username });
    if (result.ok) {
      // «Nuevo viaje» esperaba al perfil: navegar a la misma dirección vuelve a pasar por su loader.
      if (new URLSearchParams(location.search).has('nuevo')) await navigate(location, { replace: true });
      return;
    }
    setBusy(false);
    const invalid = profileFieldErrors(result.body);
    setFields(invalid);
    if (Object.keys(invalid).length === 0) setError(problemMessage(parseProblem(result.body), 'No se ha podido guardar. Inténtalo de nuevo.'));
  }

  return (
    <FormPage title="Elige cómo te verán">
      <p className="text-body">Ya has entrado. Falta tu nombre y un usuario para firmar tus viajes.</p>
      <form ref={form} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <ProfileFields displayName={displayName} username={username} onDisplayName={setDisplayName} onUsername={setUsername} errors={fields} />
        <p className="text-sm text-muted">Son públicos. El correo no se enseña.</p>
        <FormError message={error} />
        <Button variant="primary" size="lg" type="submit" disabled={busy} className="rounded-full!">
          Guardar y seguir
        </Button>
      </form>
      <p className="text-sm text-muted">
        Antes puedes leer la{' '}
        <Link to="/privacidad" className="text-accent underline">
          política de privacidad
        </Link>{' '}
        y las{' '}
        <Link to="/condiciones" className="text-accent underline">
          condiciones de uso
        </Link>
        .
      </p>
      <Button
        variant="ghost"
        className="self-center"
        onClick={() => {
          beginSignOut();
          void navigate('/', { replace: true });
        }}
      >
        Cerrar sesión
      </Button>
    </FormPage>
  );
}
