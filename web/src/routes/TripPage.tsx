import { isRouteErrorResponse, useLoaderData, useParams, useRouteError, data, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { App } from '@/components/App';
import { useDuplicate } from '@/components/DuplicateFlow';
import { MessagePage } from '@/components/MessagePage';
import { TripStoreProvider } from '@/components/TripStoreProvider';
import { tripFromApi, type LoadedTrip } from '@/lib/apiTrip';
import { authorOf, type Author } from '@/lib/author';

/** El autor va aparte de `LoadedTrip`: un enlace secreto, que comparte el modelo, nunca lo lleva. */
type PublicLoadedTrip = LoadedTrip & { author: Author | undefined };

/** Pide el viaje y su geometría a la vez; un 404 de cualquiera de los dos es «no encontrado». */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<PublicLoadedTrip> {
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
  return { ...tripFromApi(trip.data, geometry.data), author: authorOf(trip.data) };
}

export function TripPage() {
  const { slug = '' } = useParams();
  const { trip, geometries, distances, idea, author } = useLoaderData<PublicLoadedTrip>();
  const duplicate = useDuplicate();

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <TripStoreProvider key={slug} trip={trip} distances={distances} resumeKey={`t:${slug}`}>
      <App geometries={geometries} distances={distances} shareSlug={slug} idea={idea} author={author} onDuplicate={() => duplicate.request(slug)} />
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
