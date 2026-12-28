import { isRouteErrorResponse, useLoaderData, useParams, useRouteError, data, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { App } from '@/components/App';
import { ViewerShell } from '@/components/SiteHeader';
import { useDuplicate } from '@/components/DuplicateFlow';
import { MessagePage } from '@/components/MessagePage';
import { TripStoreProvider } from '@/components/TripStoreProvider';
import { tripFromApi, type LoadedTrip } from '@/lib/apiTrip';

/** Pide el viaje y su geometría a la vez; un 404 de cualquiera de los dos es «no encontrado». */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<LoadedTrip> {
  const slug = params['slug'] ?? '';
  const path = { slug };
  const [trip, geometry] = await Promise.all([
    api.GET('/api/v1/public/trips/{slug}', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/public/trips/{slug}/geometry', { params: { path }, signal: request.signal }),
  ]);

  if (trip.response.status === 404 || geometry.response.status === 404) {
    throw data(null, { status: 404 });
  }
  if (trip.data === undefined || geometry.data === undefined) {
    throw new Error(`La API respondió ${trip.response.status} y ${geometry.response.status}.`);
  }
  return tripFromApi(trip.data, geometry.data);
}

export function TripPage() {
  const { slug = '' } = useParams();
  const { trip, geometries, distances, kind } = useLoaderData<LoadedTrip>();
  const duplicate = useDuplicate();

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <TripStoreProvider key={slug} trip={trip}>
      <ViewerShell>
        <App geometries={geometries} distances={distances} {...(kind === 'TEMPLATE' ? { onDuplicate: () => duplicate.request(slug) } : {})} />
      </ViewerShell>
      {duplicate.dialog}
    </TripStoreProvider>
  );
}

export function TripError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <MessagePage title="Viaje no encontrado">El enlace no existe o el viaje ya no es público.</MessagePage>;
  }
  return <MessagePage title="No se ha podido cargar el viaje" retry>Prueba de nuevo en unos minutos.</MessagePage>;
}
