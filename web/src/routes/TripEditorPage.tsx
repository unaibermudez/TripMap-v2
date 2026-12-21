import { useMemo, useState } from 'react';
import { tripApi } from '@/api/trip';
import { data, isRouteErrorResponse, Link, redirect, useLoaderData, useParams, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { itineraryApi } from '@/api/itinerary';
import { ChapterList } from '@/components/editor/ChapterList';
import { EditorMap } from '@/components/editor/EditorMap';
import { EditorStoreProvider } from '@/components/editor/EditorStoreProvider';
import { LeaveGuard, SaveControls, SaveFeedback, SaveStatus } from '@/components/editor/SaveControls';
import { ProposalsPanel } from '@/components/editor/ProposalsPanel';
import { ShareDialog } from '@/components/editor/ShareDialog';
import { MobileTabs } from '@/components/editor/MobileTabs';
import { TripSummary } from '@/components/editor/TripSummary';
import { useNarrowScreen } from '@/components/editor/useNarrowScreen';
import { useEditorStore } from '@/components/editor/EditorStoreProvider';
import { MessagePage } from '@/components/MessagePage';
import { Button, ButtonLink } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { SiteHeader } from '@/components/SiteHeader';
import { visibilityLabel } from '@/lib/tripList';
import { initAuth, useAuth } from '@/lib/auth';
import { legsFromGeometry, type Leg } from '@/lib/distances';
import type { ItineraryDocument } from '@/lib/editor';
import type { ItineraryApi } from '@/lib/itinerarySave';
import type { TripDetails } from '@/lib/tripPatch';

interface LoadedEditor {
  trip: TripDetails;
  document: ItineraryDocument;
  /** ETag del itinerario, el que va en `If-Match` al guardarlo. */
  version: string;
  /** Tramos por carretera; vacío si no se han podido leer. */
  legs: Record<string, Leg>;
}

/** Pide el viaje y su itinerario a la vez. Sin sesión, al login con el retorno a esta página. */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<LoadedEditor> {
  await initAuth();
  if (useAuth.getState().status !== 'authenticated') {
    const url = new URL(request.url);
    throw redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  }
  const path = { id: params['id'] ?? '' };
  const [trip, itinerary, geometry] = await Promise.all([
    api.GET('/api/v1/trips/{id}', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/trips/{id}/itinerary', { params: { path }, signal: request.signal }),
    // Las distancias son un detalle: si no llegan, el editor funciona igual.
    api.GET('/api/v1/trips/{id}/geometry', { params: { path }, signal: request.signal }).catch(() => null),
  ]);
  for (const { response } of [trip, itinerary]) {
    if (response.status === 404 || response.status === 403) throw data(null, { status: response.status });
  }
  if (trip.data === undefined || itinerary.data === undefined) {
    throw new Error(`La API respondió ${trip.response.status} y ${itinerary.response.status}.`);
  }
  // Un viaje ajeno pero público se lee con 200; el editor solo es para quien puede editarlo.
  if (!trip.data.canEdit) throw data(null, { status: 403 });
  const version = itinerary.response.headers.get('ETag') ?? `"${trip.data.version}"`;
  const legs = geometry?.data === undefined ? {} : legsFromGeometry(geometry.data);
  return { trip: trip.data, document: itinerary.data, version, legs };
}

export function TripEditorPage() {
  const { id = '' } = useParams();
  const { trip, document, version, legs } = useLoaderData<LoadedEditor>();

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <EditorStoreProvider key={id} document={document} version={version} legs={legs} trip={trip}>
      <EditorShell tripId={id} />
    </EditorStoreProvider>
  );
}

/** La cabecera y el cuerpo del editor; lo último que se sabe del viaje en el servidor lo guarda el store. */
function EditorShell({ tripId: id }: { tripId: string }) {
  const current = useEditorStore((s) => s.tripBase);
  const [sharing, setSharing] = useState(false);
  const itinerary = useMemo(() => itineraryApi(id), [id]);
  const trips = useMemo(() => tripApi(id), [id]);
  if (current === null) return null;

  return (
      <div className="flex h-full flex-col">
        <SiteHeader
          center={
            <nav aria-label="Ruta" className="flex min-w-0 items-center gap-2 text-sm">
              <Link to="/mis-viajes" className="hidden shrink-0 text-secondary no-underline hover:text-title md:inline">
                Mis viajes
              </Link>
              <span aria-hidden="true" className="hidden text-muted md:inline">
                <Icon name="chevron" size={14} />
              </span>
              <h1 className="truncate font-medium text-title">{current.title}</h1>
              <SaveStatus />
            </nav>
          }
          actions={
            <>
              {/* Con cambios sin guardar, LeaveGuard pregunta antes de salir. */}
              <ButtonLink variant="ghost" size="sm" to={`/mis-viajes/${id}/ver`} aria-label="Ver en el visor">
                <Icon name="eye" />
                <span className="hidden md:inline">Ver</span>
              </ButtonLink>
              <Button size="sm" variant="secondary" type="button" aria-label={`Compartir · ${visibilityLabel(current.visibility)}`} onClick={() => setSharing(true)}>
                <Icon name="share" />
                <span className="hidden md:inline">
                  Compartir <span className="text-muted">· {visibilityLabel(current.visibility)}</span>
                </span>
              </Button>
              <SaveControls api={itinerary} tripApi={trips} />
            </>
          }
        />
        <SaveFeedback />
        <LeaveGuard />
        <ShareDialog trip={current} open={sharing} onClose={() => setSharing(false)} />
        <EditorBody tripId={id} title={current.title} itinerary={itinerary} />
      </div>
  );
}

interface EditorBodyProps {
  tripId: string;
  title: string;
  itinerary: ItineraryApi;
}

/** Panel en esquema y mapa. Hasta 640 px son dos pestañas; el mapa sigue montado y con su tamaño, solo se oculta. */
function EditorBody({ tripId, title, itinerary }: EditorBodyProps) {
  const narrow = useNarrowScreen();
  const tab = useEditorStore((s) => s.mobileTab);
  const proposalsOpen = useEditorStore((s) => s.proposals.open);
  const hideList = narrow && tab !== 'list';
  const hideMap = narrow && tab !== 'map';
  return (
    <>
      {narrow ? <MobileTabs /> : null}
      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          id="editor-panel-list"
          {...(narrow ? { role: 'tabpanel', 'aria-labelledby': 'editor-tab-list' } : {})}
          className={`thin-scroll flex flex-col gap-5 overflow-y-auto bg-basalt px-4 py-5 sm:px-5 lg:w-[28rem] lg:shrink-0 xl:w-[34rem] ${hideList ? 'max-sm:invisible max-sm:absolute max-sm:inset-0' : narrow ? 'max-sm:absolute max-sm:inset-0' : ''}`}
        >
          <TripSummary />
          <ChapterList tripId={tripId} title={title} />
        </div>
        <div
          id="editor-panel-map"
          data-testid="editor-map-slot"
          {...(narrow ? { role: 'tabpanel', 'aria-labelledby': 'editor-tab-map' } : {})}
          className={`min-h-64 flex-1 border-t border-hairline lg:min-h-0 lg:border-t-0 lg:border-l ${hideMap ? 'max-sm:invisible max-sm:absolute max-sm:inset-0' : narrow ? 'max-sm:absolute max-sm:inset-0' : ''}`}
        >
          <EditorMap />
        </div>
        {proposalsOpen ? <ProposalsPanel tripId={tripId} itinerary={itinerary} /> : null}
      </div>
    </>
  );
}

export function TripEditorError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <MessagePage title="Viaje no encontrado">No existe o no es tuyo.</MessagePage>;
  }
  if (isRouteErrorResponse(error) && error.status === 403) {
    return <MessagePage title="Sin permiso">Puedes ver este viaje, pero no editarlo.</MessagePage>;
  }
  return <MessagePage title="No se ha podido cargar el editor" retry>Prueba de nuevo en unos minutos.</MessagePage>;
}
