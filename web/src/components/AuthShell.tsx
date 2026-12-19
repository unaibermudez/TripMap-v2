import type { ReactNode } from 'react';
import { SiteHeader } from '@/components/SiteHeader';

/**
 * Las pantallas de acceso: columna de formulario de 400 px y, desde 1024 px, una
 * imagen estática del mapa al lado. El fondo es CSS en un elemento oculto en móvil,
 * así que ahí ni se descarga; no se instancia MapLibre.
 */
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      <div className="flex lg:min-h-[calc(100%-3.5rem)]">
        <div
          data-testid="auth-map"
          aria-hidden="true"
          className="relative hidden flex-[1.1] bg-[url('/auth-mapa.jpg')] bg-cover bg-[position:50%_55%] lg:block"
        >
          <div className="absolute inset-0 bg-gradient-to-r from-basalt/20 to-basalt/90" />
        </div>
        <main className="flex min-w-0 flex-1 justify-center px-6 pt-10 pb-16 lg:items-center lg:p-10">
          <div className="flex w-full max-w-[400px] flex-col gap-5">
            <h1 className="font-serif text-4xl leading-tight font-medium text-title">{title}</h1>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
