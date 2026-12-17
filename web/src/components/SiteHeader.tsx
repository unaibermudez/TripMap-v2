import { useEffect, useRef, type ReactNode } from 'react';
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
  const leaving = useRef(false);

  // La sesión se cierra cuando este menú se desmonta, es decir, cuando la portada ya está pintada:
  // si se cierra antes, la página protegida aún montada ve el cierre y redirige a /login.
  useEffect(
    () => () => {
      if (leaving.current) void logout();
    },
    [],
  );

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
          // Si el editor tiene cambios sin guardar, frena la navegación y la sesión no se cierra.
          leaving.current = true;
          await navigate('/');
          if (window.location.pathname !== '/') leaving.current = false;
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
