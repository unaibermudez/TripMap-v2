import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { LoadingPage } from '@/components/MessagePage';
import { useAuth } from '@/lib/auth';
import { forgetNext, recallNext } from '@/lib/intent';
import { safeNext } from '@/lib/problem';

/**
 * Vuelta de Google: el servidor ya puso la cookie de refresh. La recuperación de la sesión
 * es la misma del arranque (`initAuth`, en main.tsx), así que aquí solo se espera su resultado.
 */
export function AuthCallbackPage() {
  const status = useAuth((s) => s.status);
  // Se lee al montar y se olvida: sirve para una sola vuelta.
  const [next] = useState(() => safeNext(recallNext()));
  useEffect(() => {
    if (status === 'authenticated') forgetNext();
  }, [status]);
  if (status === 'authenticated') return <Navigate to={next} replace />;
  if (status === 'anonymous') return <Navigate to="/login?error=oauth-failed" replace />;
  return <LoadingPage label="Entrando…" />;
}
