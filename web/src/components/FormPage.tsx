import type { ReactNode } from 'react';
import { PageShell } from '@/components/SiteHeader';

/** Una columna centrada con su título, para elegir y editar el perfil. */
export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PageShell>
      <main className="mx-auto flex w-full max-w-[470px] flex-col gap-4 px-5 pt-10 pb-16">
        <h1 className="font-serif text-4xl leading-tight font-medium text-title">{title}</h1>
        {children}
      </main>
    </PageShell>
  );
}
