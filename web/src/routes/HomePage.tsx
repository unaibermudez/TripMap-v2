import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { LoaderFunctionArgs, ShouldRevalidateFunctionArgs } from 'react-router';
import { Link, useLoaderData, useLocation, useNavigate } from 'react-router';
import { api } from '@/api/client';
import { ButtonLink } from '@/components/Button';
import { CatalogCard } from '@/components/CatalogCard';
import { useDuplicate } from '@/components/DuplicateFlow';
import { Notice } from '@/components/Notice';
import { Logo, ViewerAccount } from '@/components/SiteHeader';
import { Skeleton } from '@/components/Skeleton';
import { TripPicker } from '@/components/TripPicker';
import { useIsMobile } from '@/components/useIsMobile';
import type { WorldMapProps } from '@/components/WorldMap';
import { completeSignOut, endSignOut, useAuth } from '@/lib/auth';
import { applyFilter, emptyFilterText, FILTERS, onlyFilterChanged, readFilter, writeFilter, type CatalogFilter } from '@/lib/catalogFilter';
import { authorName } from '@/lib/author';
import { asksForList, readView, saveView, type HomeView } from '@/lib/homeView';
import { useProviders } from '@/lib/providers';
import { cardEntry, fetchAllTrips, PAGE_SIZE, tripKind, type PublicTrip } from '@/lib/publicTrips';

/** Todos los viajes públicos, o `null` si no se han podido leer. */
export async function loader({ request }: LoaderFunctionArgs): Promise<PublicTrip[] | null> {
  await completeSignOut();
  try {
    return await fetchAllTrips(async (page) => {
      const { data } = await api.GET('/api/v1/public/trips', { params: { query: { page, size: PAGE_SIZE } }, signal: request.signal });
      return data;
    });
  } catch {
    return null;
  }
}

/**
 * Los viajes solo se saltan la relectura cuando cambia únicamente el filtro `tipo`. Al salir de la
 * sesión (el loader la cierra), al cambiar de ruta, de hash o al pulsar el enlace a `/` estando en `/`,
 * se decide como siempre.
 */
export function shouldRevalidate({ currentUrl, nextUrl, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs): boolean {
  if (useAuth.getState().signingOut || currentUrl.pathname !== nextUrl.pathname) return true;
  return onlyFilterChanged(currentUrl, nextUrl) ? false : defaultShouldRevalidate;
}

const pill = 'flex h-[52px] shrink-0 items-center rounded-full border border-line bg-plate shadow-[0_4px_16px_rgb(0_0_0/0.35)]';

/** El logo y la cuenta, flotando sobre el mapa o el listado. */
function HomeHeader() {
  const signedIn = useAuth((s) => s.status === 'authenticated' && s.user !== null);
  const anonymous = useAuth((s) => s.status === 'anonymous');
  const registration = useProviders()?.registration === true;
  const link = 'flex h-11 items-center rounded-full px-3 text-[15px] font-semibold whitespace-nowrap text-title no-underline hover:bg-white/5';
  return (
    <header className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2">
      <div className={`pointer-events-auto px-4 max-[359px]:[&_span]:sr-only ${pill}`}>
        <Logo />
      </div>
      <div className={`pointer-events-auto gap-1 px-1 ${pill}`}>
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

const VIEWS: { id: HomeView; label: string }[] = [
  { id: 'map', label: 'Mapa' },
  { id: 'list', label: 'Listado' },
];

/** Mapa o listado: arriba en escritorio y, en móvil, un botón abajo que lleva al otro. */
function ViewToggle({ view, phone, onChange }: { view: HomeView; phone: boolean; onChange: (view: HomeView) => void }) {
  const shadow = 'shadow-[0_4px_16px_rgb(0_0_0/0.35)]';
  if (phone) {
    return (
      <button
        type="button"
        onClick={() => onChange(view === 'map' ? 'list' : 'map')}
        className={`absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] left-1/2 z-10 h-12 -translate-x-1/2 cursor-pointer rounded-full bg-title px-6 text-[15px] font-semibold whitespace-nowrap text-basalt ${shadow}`}
      >
        {view === 'map' ? 'Ver listado' : 'Ver mapa'}
      </button>
    );
  }
  return (
    <div role="group" aria-label="Vista" className={`absolute top-[14px] left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-full border border-line bg-plate p-1 ${shadow}`}>
      {VIEWS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          onClick={() => onChange(id)}
          className="h-10 cursor-pointer rounded-full px-5 text-sm font-semibold text-ui hover:text-title aria-pressed:bg-title aria-pressed:text-basalt"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Filters({ filter, onFilter }: { filter: CatalogFilter; onFilter: (id: CatalogFilter) => void }) {
  return (
    <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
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

function LegalLinks({ className, linkClassName }: { className: string; linkClassName: string }) {
  const link = `inline-flex items-center hover:text-title ${linkClassName}`;
  return (
    <footer className={`flex flex-wrap items-center gap-x-2 text-xs text-muted ${className}`}>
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

/** Mientras se leen los viajes. */
export function HomeFallback() {
  return (
    <div className="relative h-full bg-basalt">
      <HomeHeader />
      <main role="status" className="flex h-full items-center justify-center p-4">
        <span className="sr-only">Cargando los viajes…</span>
        <Skeleton className="h-24 w-64 rounded-[18px]" />
      </main>
    </div>
  );
}

/** MapLibre pesa: se descarga con la portada ya pintada, y solo si se va a ver el mapa. */
function useWorldMap(wanted: boolean, onFail: () => void) {
  const [component, setComponent] = useState<ComponentType<WorldMapProps> | null>(null);
  useEffect(() => {
    if (!wanted || component !== null) return;
    import('@/components/WorldMap')
      .then((module) => setComponent(() => module.WorldMap))
      .catch(onFail);
  }, [wanted, component, onFail]);
  return component;
}

export function HomePage() {
  const signingOut = useAuth((s) => s.signingOut);
  // La portada ya está pintada: la página protegida de la que venía se ha desmontado.
  useEffect(() => {
    if (signingOut) endSignOut();
  }, [signingOut]);
  const trips = useLoaderData<PublicTrip[] | null>();
  const phone = useIsMobile();
  // «Explorar» de la cabecera llega con `#catalogo`: el listado, diga lo que diga lo recordado.
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const filter = readFilter(search);
  const [chosenView, setChosenView] = useState(readView);
  const [mapFailed, setMapFailed] = useState(false);
  const view: HomeView = mapFailed || asksForList(search, hash) ? 'list' : chosenView;
  const [fail] = useState(() => () => setMapFailed(true));
  const WorldMap = useWorldMap(view === 'map', fail);
  useEffect(() => {
    if (hash !== '') document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  const duplicate = useDuplicate();
  const [picked, setPicked] = useState<string[]>([]);
  const pickedTrips = picked.flatMap((slug) => trips?.find((trip) => trip.slug === slug) ?? []);

  const changeView = (next: HomeView) => {
    setChosenView(next);
    saveView(next);
    setPicked([]);
    if (next === 'map') {
      // Si el mapa falló, se vuelve a intentar.
      setMapFailed(false);
      if (asksForList(search, hash)) void navigate({ search: writeFilter(search, 'todos') }, { replace: true, preventScrollReset: true });
    }
  };
  const pick = (slugs: string[]) => {
    const [only, ...others] = slugs;
    // En escritorio un clic abre el viaje; en móvil sale antes su tarjeta.
    if (!phone && only !== undefined && others.length === 0) void navigate(`/t/${only}`);
    else setPicked(slugs);
  };
  // Una entrada de historial por filtro (el botón atrás deshace el cambio); `#catalogo` se conserva.
  const onFilter = (id: CatalogFilter) => {
    // Quitar el filtro no debe devolver al mapa a quien está en el listado.
    // Y se recuerda: al volver de un viaje, sin filtro en la URL, sigue siendo el listado.
    setChosenView('list');
    saveView('list');
    void navigate({ search: writeFilter(search, id), hash }, { preventScrollReset: true });
  };

  const error = (
    <Notice tone="error">
      No se han podido cargar los viajes.{' '}
      <ButtonLink to="/" reloadDocument variant="ghost" size="sm">
        Reintentar
      </ButtonLink>
    </Notice>
  );
  const emptyText = 'Todavía no hay viajes ni itinerarios publicados.';
  const shown = applyFilter(trips ?? [], filter);
  const filterText = shown.length === 0 ? emptyFilterText(filter) : null;

  let content: ReactNode;
  if (view === 'map') {
    const overlay = 'absolute inset-x-3 top-20 z-10 mx-auto w-fit max-w-md rounded-2xl border border-line bg-plate px-4 py-3';
    content = (
      <main className="absolute inset-0">
        <h1 className="sr-only">{TITLE}</h1>
        <p className="sr-only">Para recorrer los viajes con teclado o lector de pantalla, cambia al listado.</p>
        {WorldMap === null ? (
          <p role="status" className="flex h-full items-center justify-center text-sm text-muted">
            Cargando el mapa…
          </p>
        ) : (
          <WorldMap
            trips={trips ?? []}
            phone={phone}
            selected={pickedTrips.length === 1 ? (pickedTrips[0]?.slug ?? null) : null}
            onPick={pick}
            onFail={fail}
            hideControls={phone && pickedTrips.length > 0}
          />
        )}
        {trips === null ? <div className={overlay}>{error}</div> : null}
        {trips?.length === 0 ? (
          <p role="status" className={`text-sm text-ui ${overlay}`}>
            {emptyText}
          </p>
        ) : null}
        {phone && pickedTrips.length > 0 ? null : (
          <LegalLinks
            className="absolute bottom-[calc(2rem+env(safe-area-inset-bottom))] left-2 rounded-full bg-plate/85 px-2 md:bottom-4 md:left-20"
            linkClassName="min-h-6"
          />
        )}
        <TripPicker trips={pickedTrips} onClose={() => setPicked([])} />
      </main>
    );
  } else {
    content = (
      <div className="h-full overflow-y-auto bg-basalt">
        <main className="mx-auto max-w-[1100px] px-4 pt-20 pb-28 md:pt-24 md:pb-10">
          <h1 className="font-serif text-[27px] leading-tight font-medium text-title md:text-[34px]">{TITLE}</h1>
          <p className="mt-2 text-[15px] text-body">Abre uno y recórrelo con sus fotos, o cópialo y ponle tus fechas.</p>
          {mapFailed ? (
            <div className="mt-4">
              <Notice tone="error">No se ha podido cargar el mapa: aquí tienes los mismos viajes.</Notice>
            </div>
          ) : null}
          <section id="catalogo" aria-label="Viajes e itinerarios" className="mt-5 scroll-mt-20">
            {trips === null ? (
              error
            ) : trips.length === 0 ? (
              <p role="status" className="text-sm text-muted">
                {emptyText}
              </p>
            ) : (
              <>
                <Filters filter={filter} onFilter={onFilter} />
                {/* Siempre montado: una región viva que aparece ya con texto no se anuncia. */}
                <p role="status" className={filterText === null ? 'sr-only' : 'mt-4 text-sm text-muted'}>
                  {filterText ?? (shown.length === 1 ? '1 resultado' : `${shown.length} resultados`)}
                </p>
                <h2 className="sr-only">Todos los viajes</h2>
                <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((trip) => (
                    <CatalogCard
                      key={trip.id}
                      entry={cardEntry(trip)}
                      kind={tripKind(trip)}
                      author={authorName(trip)}
                      onDuplicate={() => duplicate.request(trip.slug)}
                    />
                  ))}
                </div>
              </>
            )}
          </section>
          <LegalLinks className="mt-6 border-t border-hairline py-2" linkClassName="min-h-11 md:min-h-8" />
        </main>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <HomeHeader />
      <ViewToggle view={view} phone={phone} onChange={changeView} />
      {content}
      {duplicate.dialog}
    </div>
  );
}
