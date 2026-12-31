import { useMemo, useState } from 'react';
import { tripApi } from '@/api/trip';
import { backupApi } from '@/api/backup';
import { data, isRouteErrorResponse, Link, redirect, useLoaderData, useParams, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { fetchLegs, itineraryApi } from '@/api/itinerary';
import { EditorMap } from '@/components/editor/EditorMap';
import { EditorPanel } from '@/components/editor/EditorPanel';
import { EditorStoreProvider, useEditorStore, useEditorStoreApi } from '@/components/editor/EditorStoreProvider';
import { ConflictDialog, LeaveGuard, SaveFeedback, SaveStatus } from '@/components/editor/SaveControls';
import { ProposalsPanel } from '@/components/editor/ProposalsPanel';
import { ShareDialog } from '@/components/editor/ShareDialog';
import { RestoreDialog } from '@/components/editor/RestoreDialog';
import { UndoRemove } from '@/components/editor/UndoRemove';
import { MessagePage } from '@/components/MessagePage';
import { Button, ButtonLink } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { SiteHeader } from '@/components/SiteHeader';
import { visibilityLabel } from '@/lib/tripList';
import { initAuth, useAuth } from '@/lib/auth';
import { legsFromGeometry, type Leg } from '@/lib/distances';
import type { ItineraryDocument } from '@/lib/editor';
import { DEFAULT_TRIP_TITLE } from '@/lib/newTrip';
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
  const services = useMemo(() => ({ itinerary: itineraryApi(id), trip: tripApi(id), backup: backupApi(id), legs: () => fetchLegs(id) }), [id]);

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <EditorStoreProvider key={id} document={document} version={version} legs={legs} trip={trip} services={services}>
      <EditorShell tripId={id} />
    </EditorStoreProvider>
  );
}

/** La cabecera y el cuerpo del editor; lo último que se sabe del viaje en el servidor lo guarda el store. */
function EditorShell({ tripId: id }: { tripId: string }) {
  const store = useEditorStoreApi();
  const current = useEditorStore((s) => s.tripBase);
  const unknown = useEditorStore((s) => s.visibilityUnknown);
  const [sharing, setSharing] = useState(false);
  if (current === null) return null;
  const audience = unknown ? null : visibilityLabel(current.visibility);

  const share = async () => {
    await store.getState().flush();
    setSharing(true);
  };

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
            <h1 className="truncate font-medium text-title">{current.title === DEFAULT_TRIP_TITLE ? 'Nuevo viaje' : current.title}</h1>
            <SaveStatus />
          </nav>
        }
        actions={
          <>
            {/* LeaveGuard guarda lo pendiente antes de salir. */}
            <ButtonLink variant="ghost" size="sm" to={`/mis-viajes/${id}/ver`} aria-label="Ver en el visor">
              <Icon name="eye" />
              <span className="hidden md:inline">Ver</span>
            </ButtonLink>
            <Button size="sm" variant="secondary" type="button" aria-label={audience === null ? 'Compartir' : `Compartir · ${audience}`} onClick={() => void share()}>
              <Icon name="share" />
              <span className="hidden md:inline">
                Compartir{audience === null ? null : <span className="text-muted"> · {audience}</span>}
              </span>
            </Button>
          </>
        }
      />
      <SaveFeedback />
      <LeaveGuard />
      <ConflictDialog />
      <RestoreDialog />
      <ShareDialog trip={current} open={sharing} onClose={() => setSharing(false)} />
      <EditorBody tripId={id} />
      <UndoRemove />
    </div>
  );
}

/** El panel y el mapa. En el móvil van uno debajo de otro y se desplazan juntos: escribiendo, el mapa se aparta. */
function EditorBody({ tripId }: { tripId: string }) {
  const proposalsOpen = useEditorStore((s) => s.proposals.open);
  return (
    <div className="thin-scroll relative flex min-h-0 flex-1 flex-col bg-basalt max-md:overflow-y-auto md:flex-row">
      <div data-testid="editor-map-slot" className="border-hairline max-md:h-[230px] max-md:shrink-0 max-md:border-b md:order-1 md:flex-1 md:border-l">
        <EditorMap />
      </div>
      {/* En el móvil las propuestas ocupan el sitio de la lista, con el mapa encima para ver sus círculos. */}
      <div id="editor-panel" className={`thin-scroll relative md:w-[26.875rem] md:shrink-0 md:overflow-y-auto ${proposalsOpen ? 'max-md:hidden' : ''}`}>
        <EditorPanel tripId={tripId} />
      </div>
      {proposalsOpen ? <ProposalsPanel tripId={tripId} /> : null}
    </div>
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
