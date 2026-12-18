import { useEffect } from 'react';
import type { LoaderFunctionArgs } from 'react-router';
import { Link, useLoaderData, useLocation } from 'react-router';
import { api } from '@/api/client';
import { CatalogCard } from '@/components/CatalogCard';
import { useDuplicate } from '@/components/DuplicateFlow';
import { ButtonLink } from '@/components/Button';
import { SiteHeader } from '@/components/SiteHeader';
import { completeSignOut, endSignOut, useAuth } from '@/lib/auth';
import type { Catalog } from '@/lib/catalog';

/** El catálogo, o `null` si no se ha podido leer: la portada sigue sirviendo, sin viajes. */
export async function loader({ request }: LoaderFunctionArgs): Promise<Catalog | null> {
  await completeSignOut();
  try {
    const { data } = await api.GET('/api/v1/public/catalog', { signal: request.signal });
    return data ?? null;
  } catch {
    return null;
  }
}

const STEPS = [
  { n: '01', color: '#e8b85c', verb: 'Elige', rest: 'un viaje hecho o un itinerario.' },
  { n: '02', color: '#7ec8e3', verb: 'Recórrelo', rest: 'parada a parada, sobre el mapa.' },
  { n: '03', color: '#b79ef0', verb: 'Duplícalo', rest: 'con tu fecha y hazlo tuyo.' },
];

function NewTripCard() {
  return (
    <Link to="/mis-viajes" className="group flex flex-col">
      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-white/20 bg-plate transition-colors group-hover:border-white/40">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-ui" aria-hidden="true">
          <path d="M13 4v18M4 13h18" />
        </svg>
        <span className="font-mono text-xs tracking-[0.12em] text-ui uppercase">Empezar un viaje</span>
      </div>
      <h3 className="mt-3 text-[17px] font-semibold text-title group-hover:underline">Crea el tuyo</h3>
      <p className="text-sm text-secondary">Búscalo en el mapa y añade tus paradas.</p>
    </Link>
  );
}

export function HomePage() {
  const signingOut = useAuth((s) => s.signingOut);
  // La portada ya está pintada: la página protegida de la que venía se ha desmontado.
  useEffect(() => {
    if (signingOut) endSignOut();
  }, [signingOut]);
  const catalog = useLoaderData<Catalog | null>();
  // «Explorar» de la cabecera llega con `#catalogo`; el desplazamiento es el de esta página, no el del `body`.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '') document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  const duplicate = useDuplicate();
  const featured = catalog?.journeys[0] ?? null;

  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      <main className="mx-auto max-w-[75rem] px-6 pt-9 pb-24">
        <section className="flex flex-wrap items-center gap-x-12 gap-y-10" aria-labelledby="home-title">
          <div className="max-w-[27.5rem] min-w-0 flex-1 basis-[23rem]">
            <p className="font-mono text-[11px] tracking-[0.14em] text-secondary uppercase">Viajes contados sobre un mapa</p>
            <h1 id="home-title" className="mt-3.5 font-serif text-[clamp(2.5rem,5vw,3.6rem)] leading-[1.03] font-medium text-title">
              Viajes que se recorren, no que se hojean
            </h1>
            <p className="mt-5 text-[17px] leading-[1.55] text-ui">
              El mapa, la línea de tiempo y el relato de cada parada en una sola pantalla. Mira un viaje hecho, copia un itinerario o escribe el tuyo.
            </p>
            <ol className="mt-6 grid gap-3 text-[15px] text-body">
              {STEPS.map(({ n, color, verb, rest }) => (
                <li key={n} className="flex gap-3.5">
                  <span className="pt-0.5 font-mono text-xs" style={{ color }}>
                    {n}
                  </span>
                  <span>
                    <b className="font-semibold text-title">{verb}</b> {rest}
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-7">
              {featured === null ? (
                <a href="#catalogo" className="inline-block rounded-[10px] bg-title px-5 py-3 text-sm font-semibold text-basalt hover:bg-white">
                  Ver los itinerarios
                </a>
              ) : (
                <Link to={`/t/${featured.slug}`} className="inline-block rounded-[10px] bg-title px-5 py-3 text-sm font-semibold text-basalt hover:bg-white">
                  Abrir {featured.title}
                </Link>
              )}
            </div>
          </div>
          <div className="min-w-0 flex-1 basis-[32rem]">
            <picture>
              <source media="(max-width: 47.99rem)" srcSet="/home-visor-movil.jpg" width={780} height={700} />
              <img
                src="/home-visor.jpg"
                width={1360}
                height={820}
                alt="El visor de un viaje sobre imagen de satélite, con la tarjeta de la parada y la línea de tiempo de los capítulos"
                fetchPriority="high"
                className="mx-auto block h-auto w-full max-w-[26rem] rounded-md border border-hairline shadow-[0_30px_70px_rgb(0_0_0/0.55)] md:max-w-none"
              />
            </picture>
          </div>
        </section>

        {catalog === null ? (
          <p role="alert" className="mt-20 text-center text-body">
            No se ha podido cargar el catálogo.{' '}
            <ButtonLink to="/" reloadDocument variant="ghost" size="sm">
              Reintentar
            </ButtonLink>
          </p>
        ) : (
          <section id="catalogo" className="mt-24" aria-label="Viajes e itinerarios">
            <h2 className="font-serif text-[1.7rem] font-medium text-title">Viajes e itinerarios</h2>
            <p className="mt-1 text-sm text-muted">Los hechos se recorren; los itinerarios se copian con tu fecha.</p>
            <div className="mt-5 grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {catalog.journeys.map((entry) => (
                <CatalogCard key={entry.id} entry={entry} kind="journey" />
              ))}
              {catalog.templates.map((entry) => (
                <CatalogCard key={entry.id} entry={entry} kind="template" onDuplicate={() => duplicate.request(entry.slug)} />
              ))}
              <NewTripCard />
            </div>
          </section>
        )}
      </main>
      {duplicate.dialog}
    </div>
  );
}
