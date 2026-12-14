import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface MessagePageProps {
  title: string;
  children?: ReactNode;
  /** La acción que resuelve la pantalla. Con ella, la salida pasa a ser un enlace discreto. */
  action?: { to: string; label: string };
  /** A dónde se vuelve; por defecto, a la portada. */
  back?: { to: string; label: string };
}

const plateLinkClass = 'plate px-4 py-2.5 font-mono text-xs tracking-[0.12em] text-ui uppercase hover:text-title';
const textLinkClass = 'font-mono text-xs tracking-[0.12em] text-ui uppercase hover:text-title';

/** Pantalla de una sola idea (cargando, no encontrado, error) con salida a la portada. */
export function MessagePage({ title, children, action, back = { to: '/', label: 'Volver a la portada' } }: MessagePageProps) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-serif text-3xl font-medium text-title">{title}</h1>
      {children === undefined ? null : <p className="max-w-md text-body">{children}</p>}
      {action === undefined ? null : (
        <Link to={action.to} className={plateLinkClass}>
          {action.label}
        </Link>
      )}
      <Link to={back.to} className={action === undefined ? plateLinkClass : textLinkClass}>
        {back.label}
      </Link>
    </main>
  );
}

/** Sin enlaces: mientras carga no hay a dónde volver. */
export function LoadingPage({ label }: { label: string }) {
  return (
    <main role="status" className="flex h-full items-center justify-center px-6 text-center text-body">
      {label}
    </main>
  );
}
