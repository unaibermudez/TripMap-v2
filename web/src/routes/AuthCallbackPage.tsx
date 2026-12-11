import { Navigate } from 'react-router';
import { LoadingPage } from '@/components/MessagePage';
import { useAuth } from '@/lib/auth';

/**
 * Vuelta de Google: el servidor ya puso la cookie de refresh. La recuperación de la sesión
 * es la misma del arranque (`initAuth`, en main.tsx), así que aquí solo se espera su resultado.
 */
export function AuthCallbackPage() {
  const status = useAuth((s) => s.status);
  if (status === 'authenticated') return <Navigate to="/mis-viajes" replace />;
  if (status === 'anonymous') return <Navigate to="/login?error=oauth-failed" replace />;
  return <LoadingPage label="Entrando…" />;
}
