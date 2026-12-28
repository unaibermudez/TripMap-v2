import { data, isRouteErrorResponse, redirect, useLoaderData, useLocation, useParams, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { App } from '@/components/App';
import { ViewerShell } from '@/components/SiteHeader';
import { MessagePage } from '@/components/MessagePage';
import { TripStoreProvider } from '@/components/TripStoreProvider';
import { tripFromItinerary, type LoadedTrip } from '@/lib/apiTrip';
import { initAuth, useAuth } from '@/lib/auth';

/**
 * El viaje del dueño en el visor, leído de los endpoints privados: sirve para
 * ver un viaje privado o sin publicar. Sin sesión, al login con el retorno a
 * esta página. `null` si el itinerario aún no tiene paradas.
 */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<LoadedTrip | null> {
  await initAuth();
  if (useAuth.getState().status !== 'authenticated') {
    const url = new URL(request.url);
    throw redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  }
  const path = { id: params['id'] ?? '' };
  const [trip, itinerary, geometry] = await Promise.all([
    api.GET('/api/v1/trips/{id}', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/trips/{id}/itinerary', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/trips/{id}/geometry', { params: { path }, signal: request.signal }),
  ]);
  if (trip.response.status === 404 || itinerary.response.status === 404) throw data(null, { status: 404 });
  if (trip.data === undefined || itinerary.data === undefined) {
    throw new Error(`La API respondió ${trip.response.status} y ${itinerary.response.status}.`);
  }
  // Sin geometría el viaje se ve igual, con el spline.
  return tripFromItinerary(trip.data, itinerary.data, geometry.data ?? { type: 'FeatureCollection', features: [] });
}

const MY_TRIPS = { to: '/mis-viajes', label: 'Volver a mis viajes' };

export function OwnerTripPage() {
  const { id = '' } = useParams();
  const loaded = useLoaderData<LoadedTrip | null>();
  // Lo pone «Copiar y editar» al llegar con la copia recién creada.
  const isCopy = (useLocation().state as { copied?: boolean } | null)?.copied === true;

  if (loaded === null) {
    return (
      <MessagePage
        title="Este viaje aún no tiene paradas"
        action={{ to: `/mis-viajes/${id}/editar`, label: 'Añadir paradas en el editor' }}
        back={MY_TRIPS}
      />
    );
  }
  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <TripStoreProvider key={id} trip={loaded.trip}>
      <ViewerShell>
        <App geometries={loaded.geometries} distances={loaded.distances} editHref={`/mis-viajes/${id}/editar`} isCopy={isCopy} />
      </ViewerShell>
    </TripStoreProvider>
  );
}

export function OwnerTripError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <MessagePage title="Viaje no encontrado" back={MY_TRIPS}>
        No existe o no es tuyo.
      </MessagePage>
    );
  }
  return (
    <MessagePage title="No se ha podido cargar el viaje" back={MY_TRIPS} retry>
      Prueba de nuevo en unos minutos.
    </MessagePage>
  );
}
