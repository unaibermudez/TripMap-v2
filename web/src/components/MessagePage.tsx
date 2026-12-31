import { useEffect, useRef, type ReactNode } from 'react';
import { Button, ButtonLink } from '@/components/Button';
import { Skeleton } from '@/components/Skeleton';
import { SiteHeader } from '@/components/SiteHeader';

interface MessagePageProps {
  title: string;
  children?: ReactNode;
  /** La acción que resuelve la pantalla. Con ella, la salida pasa a ser secundaria. */
  action?: { to: string; label: string };
  /** A dónde se vuelve; por defecto, a la portada. */
  back?: { to: string; label: string };
  /** Ofrece «Reintentar» (recarga la página): para los errores que pueden ser pasajeros. */
  retry?: boolean;
  /** Lleva el foco al título: para cuando la pantalla sustituye a lo que se estaba usando. */
  focusTitle?: boolean;
}

/** La barra de 56 px y, debajo, el contenido: ningún estado se queda sin cabecera. */
function StateShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-basalt">
      <SiteHeader />
      {children}
    </div>
  );
}

/** Pantalla de una sola idea (no encontrado, error) con cabecera y salida a la portada. */
export function MessagePage({ title, children, action, back = { to: '/', label: 'Volver a la portada' }, retry = false, focusTitle = false }: MessagePageProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) heading.current?.focus();
  }, [focusTitle]);
  return (
    <StateShell>
      <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-8 text-center">
        <h1 ref={heading} tabIndex={focusTitle ? -1 : undefined} className="max-w-md font-serif text-3xl font-medium text-title outline-none">
          {title}
        </h1>
        {children === undefined ? null : <p className="max-w-md text-body">{children}</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-2.5">
          {retry ? (
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reintentar
            </Button>
          ) : null}
          {action === undefined ? null : (
            <ButtonLink to={action.to} variant={retry ? 'secondary' : 'primary'}>
              {action.label}
            </ButtonLink>
          )}
          <ButtonLink to={back.to} variant={retry || action !== undefined ? 'secondary' : 'primary'}>
            {back.label}
          </ButtonLink>
        </div>
      </main>
    </StateShell>
  );
}

/** Carga con cabecera y esqueleto en lugar de una línea de texto; `label` solo lo lee el lector de pantalla. */
export function LoadingPage({ label }: { label: string }) {
  return (
    <StateShell>
      <main role="status" className="mx-auto flex w-full max-w-3xl min-h-0 flex-1 flex-col gap-4 px-6 py-8">
        <span className="sr-only">{label}</span>
        <Skeleton className="h-9 w-2/5" />
        <Skeleton className="h-[72px]" />
        <Skeleton className="h-[72px]" />
        <Skeleton className="h-[72px]" />
      </main>
    </StateShell>
  );
}
