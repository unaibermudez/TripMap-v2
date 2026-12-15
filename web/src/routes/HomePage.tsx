import type { LoaderFunctionArgs } from 'react-router';
import { Link, useLoaderData } from 'react-router';
import { api } from '@/api/client';
import { CatalogCard, KindTag, Stats } from '@/components/CatalogCard';
import { CatalogCover } from '@/components/CatalogCover';
import { useDuplicate } from '@/components/DuplicateFlow';
import { SiteHeader, linkClass } from '@/components/SiteHeader';
import { entryWhen, isEmpty, splitJourneys, type Catalog } from '@/lib/catalog';

/** El catálogo, o `null` si no se ha podido leer: la portada sigue sirviendo, sin viajes. */
export async function loader({ request }: LoaderFunctionArgs): Promise<Catalog | null> {
  try {
    const { data } = await api.GET('/api/v1/public/catalog', { signal: request.signal });
    return data ?? null;
  } catch {
    return null;
  }
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="mt-12" aria-label={title}>
      <h2 className="font-serif text-[1.65rem] font-medium text-title">{title}</h2>
      <p className="mt-1 text-sm text-muted">{hint}</p>
      <div className="mt-5 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

export function HomePage() {
  const catalog = useLoaderData<Catalog | null>();
  const duplicate = useDuplicate();
  const { featured, others } = catalog === null ? { featured: null, others: [] } : splitJourneys(catalog);

  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-6 pt-4 pb-20">
        {catalog === null ? (
          <p role="alert" className="mt-16 text-center text-body">
            No se ha podido cargar el catálogo.{' '}
            <Link to="/" reloadDocument className={linkClass}>
              Reintentar
            </Link>
          </p>
        ) : isEmpty(catalog) ? (
          <div className="mt-16 text-center">
            <h1 className="font-serif text-5xl font-medium text-title">TripMap</h1>
            <p className="mt-3 text-body">Viajes contados sobre un mapa, con su línea de tiempo. Todavía no hay ninguno publicado.</p>
          </div>
        ) : (
          <>
            <h1 className="sr-only">TripMap: viajes contados sobre un mapa</h1>
            {featured === null ? null : (
              <article className="plate grid overflow-hidden rounded-2xl md:grid-cols-[1fr_1.1fr]">
                <div className="flex flex-col justify-center gap-3 px-7 py-8">
                  <div>
                    <KindTag kind="journey" />
                  </div>
                  <h2 className="font-serif text-[clamp(2rem,4vw,2.9rem)] leading-[1.05] font-medium text-title">{featured.title}</h2>
                  <p className="max-w-[44ch] text-body">{featured.description ?? entryWhen(featured)}</p>
                  <Stats entry={featured} />
                  <div className="mt-1">
                    <Link to={`/t/${featured.slug}`} className="inline-block rounded-[10px] bg-title px-4 py-2.5 text-sm font-semibold text-basalt hover:bg-white">
                      Abrir el viaje
                    </Link>
                  </div>
                </div>
                <div className="order-first min-h-52 md:order-none md:min-h-72" aria-hidden="true">
                  <CatalogCover trace={featured.trace} kind="journey" />
                </div>
              </article>
            )}
            {others.length === 0 ? null : (
              <Section title="Viajes hechos" hint="Contados sobre su mapa.">
                {others.map((entry) => (
                  <CatalogCard key={entry.id} entry={entry} kind="journey" />
                ))}
              </Section>
            )}
            {catalog.templates.length === 0 ? null : (
              <Section title="Itinerarios" hint="Plantillas para ver y copiar.">
                {catalog.templates.map((entry) => (
                  <CatalogCard key={entry.id} entry={entry} kind="template" onDuplicate={() => duplicate.request(entry.slug)} />
                ))}
              </Section>
            )}
          </>
        )}
      </main>
      {duplicate.dialog}
    </div>
  );
}
