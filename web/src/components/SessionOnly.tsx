import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { LoadingPage } from '@/components/MessagePage';
import { useAuth } from '@/lib/auth';

/** Ruta protegida: sin sesión, al login con el retorno a esta página. */
export function SessionOnly({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const signingOut = useAuth((s) => s.signingOut);
  const location = useLocation();
  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return children;
}
