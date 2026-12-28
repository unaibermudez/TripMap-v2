import { useEffect } from 'react';
import type { LoaderFunctionArgs, ShouldRevalidateFunctionArgs } from 'react-router';
import { Link, useLoaderData, useLocation, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { CatalogCard } from '@/components/CatalogCard';
import { buttonClasses } from '@/lib/buttonClass';
import { useDuplicate } from '@/components/DuplicateFlow';
import { ButtonLink } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { Skeleton } from '@/components/Skeleton';
import { SiteHeader } from '@/components/SiteHeader';
import { completeSignOut, endSignOut, useAuth } from '@/lib/auth';
import type { Catalog } from '@/lib/catalog';
import { applyFilter, emptyFilterText, FILTERS, onlyFilterChanged, readFilter, writeFilter } from '@/lib/catalogFilter';
import { catalogView, heroAction } from '@/lib/home';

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

/**
 * El catálogo solo se salta la relectura cuando cambia únicamente el filtro `tipo`. Al salir de la
 * sesión (el loader la cierra), al cambiar de ruta, de hash o al pulsar el enlace a `/` estando en `/`,
 * se decide como siempre.
 */
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs): boolean {
  if (useAuth.getState().signingOut || currentUrl.pathname !== nextUrl.pathname) return true;
  return onlyFilterChanged(currentUrl, nextUrl) ? false : defaultShouldRevalidate;
}

const STEPS = [
  { n: '01', color: 'text-warn', verb: 'Elige', rest: 'un viaje hecho o un itinerario.' },
  { n: '02', color: 'text-accent', verb: 'Recórrelo', rest: 'parada a parada, sobre el mapa.' },
  { n: '03', color: 'text-ok', verb: 'Duplícalo', rest: 'con tu fecha y hazlo tuyo.' },
];

function NewTripCard() {
  return (
    <Link
      to="/mis-viajes"
      className="group flex min-h-[200px] flex-col items-center justify-center gap-3.5 rounded-lg border border-dashed border-line p-6 text-center transition-colors hover:border-body sm:min-h-[300px]"
    >
      <span className="flex size-11 items-center justify-center rounded-full border border-line text-title">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </span>
      <h3 className="font-serif text-2xl font-medium text-title group-hover:underline">Empezar un viaje</h3>
      <p className="max-w-[14rem] text-sm text-body">En blanco o desde un itinerario. Se crea privado.</p>
    </Link>
  );
}

function Footer() {
  return (
    <footer className="mt-14 flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-hairline px-5 py-5 text-xs text-muted sm:px-14 sm:text-[13px]">
      <span>TripMap</span>
      <Link to="/condiciones" className="underline hover:text-title">
        Condiciones de uso
      </Link>
      <Link to="/privacidad" className="underline hover:text-title">
        Política de privacidad
      </Link>
      <Link to="/creditos" className="underline hover:text-title">
        Créditos de las fotos
      </Link>
      <span>Imágenes del mapa: Esri, Maxar, Earthstar Geographics y la comunidad de usuarios SIG</span>
    </footer>
  );
}

/** Mientras se lee el catálogo: la cabecera y las tarjetas en esqueleto. */
export function HomeFallback() {
  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      <main role="status" className="px-5 pt-10 sm:px-14">
        <span className="sr-only">Cargando el catálogo…</span>
        <Skeleton className="h-10 w-3/5 max-w-md" />
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[300px] rounded-lg" />
          ))}
        </div>
      </main>
    </div>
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
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const filter = readFilter(search);
  useEffect(() => {
    if (hash !== '') document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  const duplicate = useDuplicate();
  const action = heroAction(catalog?.journeys[0] ?? null);
  const view = catalogView(catalog);
  const shown = catalog === null ? null : applyFilter(catalog, filter);
  const emptyText = view === 'ready' && shown !== null && shown.journeys.length + shown.templates.length === 0 ? emptyFilterText(filter) : null;

  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      <main>
        <section className="relative flex min-h-[520px] items-end overflow-hidden sm:min-h-[560px] lg:min-h-[600px] lg:items-center" aria-labelledby="home-title">
          <picture aria-hidden="true">
            <source media="(max-width: 47.99rem)" srcSet="/home-mapa-movil.jpg" width={500} height={844} />
            <img src="/auth-mapa.jpg" width={1440} height={900} alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover object-[75%_50%]" />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-t from-basalt from-20% via-basalt/80 via-55% to-basalt/25 lg:bg-gradient-to-r lg:from-basalt lg:via-basalt/90 lg:via-35% lg:to-basalt/0 lg:to-75%" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-basalt to-transparent" />
          <div className="relative w-full max-w-[44rem] min-w-0 px-5 pt-16 pb-8 sm:px-14 lg:py-24">
            <p className="font-mono text-[11px] tracking-wider text-muted uppercase">Viajes contados sobre un mapa</p>
            <h1 id="home-title" className="mt-4 font-serif text-[clamp(2.5rem,7vw,4.25rem)] leading-[1.03] font-medium text-title">
              Viajes que se recorren, no que se hojean
            </h1>
            <p className="mt-5 max-w-[32.5rem] text-base leading-[1.55] text-secondary-strong sm:text-lg">
              El mapa, la línea de tiempo y el relato de cada parada en una sola pantalla. Mira un viaje hecho, copia un itinerario o escribe el tuyo.
            </p>
            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:gap-3">
              {action.toTrip ? (
                <ButtonLink to={action.to} variant="primary" size="lg">
                  {action.label}
                </ButtonLink>
              ) : (
                <a href={action.to} className={buttonClasses('primary', 'lg')}>
                  {action.label}
                </a>
              )}
              <ButtonLink to="/mis-viajes" variant="secondary" size="lg">
                Crear mi viaje
              </ButtonLink>
            </div>
          </div>
        </section>

        <section aria-label="Cómo funciona" className="px-5 sm:px-14">
          <ol className="grid gap-x-10 border-b border-hairline pb-2 sm:grid-cols-3 sm:pb-9">
            {STEPS.map(({ n, color, verb, rest }) => (
              <li key={n} className="flex gap-3.5 border-t border-hairline py-3.5 sm:border-t-0 sm:py-0">
                <span className={`pt-0.5 font-mono text-[13px] ${color}`}>{n}</span>
                <span className="text-sm text-body">
                  <b className="block text-base font-medium text-title">{verb}</b> {rest}
                </span>
              </li>
            ))}
          </ol>
        </section>

        {view === 'error' ? (
          <div className="px-5 pt-14 sm:px-14">
            <Notice tone="error">
              No se ha podido cargar el catálogo.{' '}
              <ButtonLink to="/" reloadDocument variant="ghost" size="sm">
                Reintentar
              </ButtonLink>
            </Notice>
          </div>
        ) : (
          <section id="catalogo" className="scroll-mt-4 px-5 pt-10 sm:px-14" aria-label="Viajes e itinerarios">
            <h2 className="font-serif text-3xl font-medium text-title sm:text-4xl">Viajes e itinerarios</h2>
            <p className="mt-1.5 text-sm text-body sm:text-[15px]">Los hechos se recorren; los itinerarios se copian con tu fecha.</p>
            {view === 'ready' ? (
              <div role="group" aria-label="Filtrar por tipo" className="mt-5 flex flex-wrap gap-2">
                {FILTERS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={filter === id}
                    // Una entrada de historial por filtro (el botón atrás deshace el cambio); `#catalogo` se conserva.
                    onClick={() => void navigate({ search: writeFilter(search, id), hash }, { preventScrollReset: true })}
                    className="h-9 cursor-pointer rounded-sm border border-line px-3.5 text-sm font-medium text-secondary hover:bg-white/5 hover:text-title aria-pressed:border-accent/45 aria-pressed:bg-white/7 aria-pressed:text-title"
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            {view === 'empty' ? (
              <p role="status" className="mt-5 text-sm text-muted">
                Todavía no hay viajes ni itinerarios publicados.
              </p>
            ) : null}
            {emptyText !== null ? (
              <p role="status" className="mt-5 text-sm text-muted">
                {emptyText}
              </p>
            ) : null}
            <div className="mt-5 grid gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
              {shown?.journeys.map((entry) => (
                <CatalogCard key={entry.id} entry={entry} kind="journey" />
              ))}
              {shown?.templates.map((entry) => (
                <CatalogCard key={entry.id} entry={entry} kind="template" onDuplicate={() => duplicate.request(entry.slug)} />
              ))}
              <NewTripCard />
            </div>
          </section>
        )}
        <Footer />
      </main>
      {duplicate.dialog}
    </div>
  );
}
