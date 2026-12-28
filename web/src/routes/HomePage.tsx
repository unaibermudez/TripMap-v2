import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { LoaderFunctionArgs, ShouldRevalidateFunctionArgs } from 'react-router';
import { Link, useLoaderData, useLocation, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { ButtonLink } from '@/components/Button';
import { useDuplicate } from '@/components/DuplicateFlow';
import { HomeMap } from '@/components/HomeMap';
import { OPEN_TRIP_ID, TripCards, TripFeature, TripRows } from '@/components/HomeTrips';
import { Notice } from '@/components/Notice';
import { Logo, ViewerAccount } from '@/components/SiteHeader';
import { Skeleton } from '@/components/Skeleton';
import { useIsMobile } from '@/components/useIsMobile';
import { completeSignOut, endSignOut, useAuth } from '@/lib/auth';
import type { Catalog } from '@/lib/catalog';
import { applyFilter, emptyFilterText, FILTERS, onlyFilterChanged, readFilter, writeFilter, type CatalogFilter } from '@/lib/catalogFilter';
import { catalogView, homeTrips, pickTrip } from '@/lib/home';
import { useProviders } from '@/lib/providers';

/** La espera al pasar por las filas, para no pedir una imagen por cada una que se cruza. */
const PREVIEW_MS = 150;
/** Lo que flota sobre el mapa: en móvil, la cabecera y los filtros arriba y la atribución abajo. */
const MOBILE_INSETS = { top: 128, right: 20, bottom: 64, left: 20 };
/** En escritorio, lo que hay entre la ruta y los bordes; abajo, además, la tarjeta. */
const DESKTOP_MARGIN = 40;
/** La separación de la tarjeta con el borde de abajo y con la ruta. */
const CARD_GAP = 52;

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

/** La píldora de arriba: el logo y la cuenta. */
function HomeHeader({ className }: { className: string }) {
  const signedIn = useAuth((s) => s.status === 'authenticated' && s.user !== null);
  const anonymous = useAuth((s) => s.status === 'anonymous');
  const registration = useProviders()?.registration === true;
  const link = 'flex h-11 items-center rounded-full px-3 text-[15px] font-semibold whitespace-nowrap text-title no-underline hover:bg-white/5';
  return (
    <header className={`flex h-[52px] shrink-0 items-center justify-between rounded-full border border-line pr-1 pl-5 ${className}`}>
      <Logo />
      <div className="flex items-center gap-1">
        {signedIn && (
          <Link to="/mis-viajes" className={link}>
            Mis viajes
          </Link>
        )}
        {anonymous && registration && (
          <Link to="/registro" className={link}>
            Crear cuenta
          </Link>
        )}
        <ViewerAccount guestClassName="hover:bg-white/5" />
      </div>
    </header>
  );
}

function Filters({ filter, onFilter, className }: { filter: CatalogFilter; onFilter: (id: CatalogFilter) => void; className: string }) {
  return (
    <div role="group" aria-label="Filtrar por tipo" className={`flex flex-wrap gap-2 ${className}`}>
      {FILTERS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={filter === id}
          onClick={() => onFilter(id)}
          className="h-11 cursor-pointer rounded-full border border-line bg-plate px-[15px] text-sm font-medium text-ui hover:border-secondary aria-pressed:border-title aria-pressed:bg-title aria-pressed:text-basalt md:h-9"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Footer() {
  const link = 'inline-flex min-h-11 items-center hover:text-title md:min-h-8';
  return (
    <footer className="mt-2 flex flex-wrap items-center gap-x-2 border-t border-hairline px-4 py-2 text-xs text-muted">
      <Link to="/condiciones" aria-label="Condiciones de uso" className={link}>
        Condiciones
      </Link>
      <span aria-hidden="true">·</span>
      <Link to="/privacidad" aria-label="Política de privacidad" className={link}>
        Privacidad
      </Link>
      <span aria-hidden="true">·</span>
      <Link to="/creditos" className={link}>
        Créditos de las fotos
      </Link>
    </footer>
  );
}

const TITLE = 'Viajes parada a parada, sobre el mapa';

/** Mientras se lee el catálogo: el armazón con las filas en esqueleto. */
export function HomeFallback() {
  return (
    <div className="h-full overflow-y-auto bg-plate md:w-[360px] md:border-r md:border-hairline wide:w-[408px]">
      <HomeHeader className="m-3 bg-raised-2" />
      <main role="status" className="flex flex-col gap-3 px-4 py-2">
        <span className="sr-only">Cargando el catálogo…</span>
        <Skeleton className="h-20 w-full" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-[10px]" />
        ))}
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
  const isMobile = useIsMobile();
  // «Explorar» de la cabecera llega con `#catalogo`; el desplazamiento es el de esta página, no el del `body`.
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const filter = readFilter(search);
  useEffect(() => {
    if (hash !== '') document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  const duplicate = useDuplicate();
  const view = catalogView(catalog);
  const trips = homeTrips(catalog === null ? null : applyFilter(catalog, filter));
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = pickTrip(trips, chosen);
  const emptyText = view === 'ready' && trips.length === 0 ? emptyFilterText(filter) : null;

  const timer = useRef<number | undefined>(undefined);
  const cancel = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => cancel, [cancel]);
  const choose = useCallback(
    (slug: string) => {
      cancel();
      setChosen(slug);
    },
    [cancel],
  );
  const preview = (slug: string) => {
    cancel();
    timer.current = window.setTimeout(() => setChosen(slug), PREVIEW_MS);
  };
  const scroller = useRef<HTMLDivElement>(null);
  // La tarjeta cambia de alto con el viaje y con la ventana: el mapa encaja la ruta por encima.
  const [measured, setMeasured] = useState({ slug: '', height: 0 });
  const measureCard = useCallback((card: HTMLElement | null) => {
    if (card === null) return;
    const measure = () => setMeasured({ slug: card.dataset['slug'] ?? '', height: card.offsetHeight });
    // Ya en el commit, antes de que se pinte.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  const desktopInsets = { top: DESKTOP_MARGIN, right: DESKTOP_MARGIN, bottom: measured.height + CARD_GAP, left: DESKTOP_MARGIN };
  const select = (slug: string, byKeyboard: boolean) => {
    choose(slug);
    // En móvil el mapa queda arriba, fuera de lo que se ve.
    if (isMobile) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scroller.current?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
    }
    // Con el teclado, el foco va al botón que abre el viaje: tabulando por las demás filas se elegirían otras.
    if (byKeyboard) requestAnimationFrame(() => document.getElementById(OPEN_TRIP_ID)?.focus({ preventScroll: true }));
  };

  // Una entrada de historial por filtro (el botón atrás deshace el cambio); `#catalogo` se conserva.
  const onFilter = (id: CatalogFilter) => void navigate({ search: writeFilter(search, id), hash }, { preventScrollReset: true });
  const filters = view === 'ready' ? <Filters filter={filter} onFilter={onFilter} className={isMobile ? '' : 'px-4 py-2.5'} /> : null;

  const notices: ReactNode =
    view === 'error' ? (
      <div className="px-4 py-3">
        <Notice tone="error">
          No se ha podido cargar el catálogo.{' '}
          <ButtonLink to="/" reloadDocument variant="ghost" size="sm">
            Reintentar
          </ButtonLink>
        </Notice>
      </div>
    ) : view === 'empty' || emptyText !== null ? (
      <p role="status" className="px-4 py-3 text-sm text-muted">
        {emptyText ?? 'Todavía no hay viajes ni itinerarios publicados.'}
      </p>
    ) : null;

  const rows = <TripRows trips={trips} selected={selected?.entry.slug} onPreview={preview} onCancel={cancel} onSelect={select} />;
  const announce = (
    <p aria-live="polite" className="sr-only">
      {selected === null ? '' : `En el mapa: ${selected.entry.title}`}
    </p>
  );

  const page = isMobile ? (
      <div ref={scroller} className="relative h-full overflow-x-hidden overflow-y-auto">
        <HomeHeader className="absolute inset-x-3 top-3 z-10 bg-plate" />
        <main>
          <div className="relative h-[clamp(300px,62svh,520px)]">
            <HomeMap trip={selected} insets={MOBILE_INSETS} />
            <div className="absolute top-[72px] left-3 z-10">{filters}</div>
          </div>
          <div id="catalogo" className="relative -mt-[18px] rounded-t-[22px] bg-basalt pt-3.5">
            <h1 className="px-4 pb-3 font-serif text-[27px] leading-tight font-medium text-title">{TITLE}</h1>
            <section aria-label="Viajes e itinerarios">
              {notices}
              {selected === null ? null : (
                <>
                  <TripCards key={filter} trips={trips} current={trips.indexOf(selected)} onSelect={choose} onDuplicate={duplicate.request} />
                  <h2 className="px-4 pt-5 pb-1.5 font-serif text-2xl font-medium text-title">{trips.length === 1 ? 'Un viaje' : `Los ${trips.length}`}</h2>
                  {rows}
                </>
              )}
            </section>
          </div>
          <div className="bg-basalt">
            <Footer />
          </div>
        </main>
        {announce}
      </div>
  ) : (
    <div className="flex h-full">
      <div ref={scroller} className="flex w-[360px] shrink-0 flex-col overflow-y-auto border-r border-hairline bg-plate wide:w-[408px]">
        <HomeHeader className="m-3 bg-raised-2" />
        <main className="flex flex-1 flex-col">
          <div className="px-4 pt-3.5 pb-1.5">
            <h1 className="font-serif text-[34px] leading-[1.12] font-medium text-title">{TITLE}</h1>
            <p className="mt-2 text-[15px] text-body">Abre uno y recórrelo con sus fotos. Los itinerarios puedes copiarlos con tus fechas.</p>
          </div>
          <section id="catalogo" aria-label="Viajes e itinerarios" className="flex-1">
            {filters}
            {notices}
            {rows}
          </section>
          <Footer />
        </main>
      </div>
      <div className="relative min-w-0 flex-1">
        {/* Hasta medir su tarjeta no hay mapa: si no, se pediría una imagen con el hueco de la anterior. */}
        <HomeMap trip={measured.slug === selected?.entry.slug ? selected : null} insets={desktopInsets} />
        {selected === null ? null : <TripFeature key={selected.entry.id} ref={measureCard} trip={selected} onDuplicate={duplicate.request} />}
        {announce}
      </div>
    </div>
  );

  return (
    <>
      {page}
      {duplicate.dialog}
    </>
  );
}
