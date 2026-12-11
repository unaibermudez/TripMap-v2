import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { logout, useAuth } from '@/lib/auth';

export const linkClass = 'font-mono text-xs tracking-[0.12em] text-ui uppercase hover:text-title';
export const buttonClass = `plate px-4 py-2.5 ${linkClass} disabled:opacity-50`;
export const inputClass =
  'w-full rounded-[3px] border border-hairline bg-plate px-3 py-2 text-ui placeholder:text-muted';

function Menu() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();

  if (status === 'unknown') return null;
  if (status === 'anonymous' || user === null) {
    return (
      <Link to="/login" className={linkClass}>
        Entrar
      </Link>
    );
  }
  return (
    <nav aria-label="Cuenta" className="flex items-center gap-4">
      <span className="hidden text-sm text-secondary sm:inline">{user.email}</span>
      <Link to="/mis-viajes" className={linkClass}>
        Mis viajes
      </Link>
      <button
        type="button"
        className={linkClass}
        onClick={() => void logout().then(() => navigate('/'))}
      >
        Salir
      </button>
    </nav>
  );
}

/** Cabecera mínima de las páginas con cuenta. El visor del viaje no la lleva: es de pantalla completa. */
export function SiteHeader() {
  return (
    <header className="flex items-center justify-between px-6 py-4">
      <Link to="/" className="font-serif text-xl text-title">
        TripMap
      </Link>
      <Menu />
    </header>
  );
}

/** Página con cabecera y desplazamiento propio (el `body` no se desplaza). */
export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      {children}
    </div>
  );
}
