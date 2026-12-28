import { data, isRouteErrorResponse, useLoaderData, useParams, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { App } from '@/components/App';
import { ViewerShell } from '@/components/SiteHeader';
import { MessagePage } from '@/components/MessagePage';
import { TripStoreProvider } from '@/components/TripStoreProvider';
import { tripFromApi, type LoadedTrip } from '@/lib/apiTrip';

/**
 * Un viaje abierto con un enlace compartido, sin sesión. Igual que `/t/:slug`, pero por
 * `/public/shared/{token}`: un enlace que no vale (no existe, revocado o caducado) y un viaje
 * privado dan el mismo 404, y no se distingue entre ellos.
 */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<LoadedTrip> {
  const path = { token: params['token'] ?? '' };
  const [trip, geometry] = await Promise.all([
    api.GET('/api/v1/public/shared/{token}', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/public/shared/{token}/geometry', { params: { path }, signal: request.signal }),
  ]);

  if (trip.response.status === 404 || geometry.response.status === 404) {
    throw data(null, { status: 404 });
  }
  if (trip.data === undefined || geometry.data === undefined) {
    throw new Error(`La API respondió ${trip.response.status} y ${geometry.response.status}.`);
  }
  return tripFromApi(trip.data, geometry.data);
}

export function SharedTripPage() {
  const { token = '' } = useParams();
  const { trip, geometries, distances } = useLoaderData<LoadedTrip>();

  return (
    // La `key` remonta el store al cambiar de enlace: hay un store por viaje.
    <TripStoreProvider key={token} trip={trip}>
      <ViewerShell>
        <App geometries={geometries} distances={distances} />
      </ViewerShell>
    </TripStoreProvider>
  );
}

export function SharedTripError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <MessagePage title="Enlace no válido">El enlace no existe, ha caducado o su dueño lo ha revocado.</MessagePage>;
  }
  return <MessagePage title="No se ha podido cargar el viaje" retry>Prueba de nuevo en unos minutos.</MessagePage>;
}
