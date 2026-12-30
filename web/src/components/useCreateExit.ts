import { useAuth } from '@/lib/auth';
import { useProviders } from '@/lib/providers';

/**
 * A dónde lleva «Contar el tuyo»: a crear un viaje con sesión, o a registrarse
 * sin ella si el registro está abierto. Mientras no se sabe, a ninguna parte.
 */
export function useCreateExit(): 'new' | 'register' | null {
  const signedIn = useAuth((state) => state.status === 'authenticated' && state.user !== null);
  const anonymous = useAuth((state) => state.status === 'anonymous');
  const registration = useProviders()?.registration === true;
  if (signedIn) return 'new';
  return anonymous && registration ? 'register' : null;
}
