import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { beginSignOut, useAuth } from '@/lib/auth';

export const linkClass = 'font-mono text-xs tracking-[0.12em] text-ui uppercase hover:text-title';
export const buttonClass = `plate px-4 py-2.5 ${linkClass} disabled:opacity-50`;
const fieldBase =
  'w-full rounded-sm border border-line bg-plate px-3 text-ui placeholder:text-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent';
export const inputClass = `h-11 ${fieldBase}`;
export const textareaClass = `${fieldBase} py-2`;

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
      {user.roles.includes('ADMIN') ? (
        <Link to="/admin" className={linkClass}>
          Administración
        </Link>
      ) : null}
      <Link to="/mi-cuenta" className={linkClass}>
        Mi cuenta
      </Link>
      <button
        type="button"
        className={linkClass}
        onClick={async () => {
          // La sesión se cierra en el loader de la portada, cuando la navegación llega: si el editor
          // tiene cambios sin guardar la frena y, hasta que se confirme, la sesión sigue abierta.
          beginSignOut();
          await navigate('/', { replace: true });
        }}
      >
        Salir
      </button>
    </nav>
  );
}

/** Cabecera de todas las páginas, también la del visor del viaje (`ViewerShell`). Mide `SITE_HEADER_HEIGHT`. */
export function SiteHeader() {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between px-6">
      <Link to="/" className="font-serif text-xl text-title">
        TripMap
      </Link>
      <Menu />
    </header>
  );
}

/** El visor de un viaje: el mismo header que el resto de páginas y, debajo, el visor a pantalla completa. */
export function ViewerShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-basalt">
      <SiteHeader />
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>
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
