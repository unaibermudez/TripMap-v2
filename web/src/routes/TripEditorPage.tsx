import { useMemo, useState } from 'react';
import { data, isRouteErrorResponse, Link, redirect, useLoaderData, useParams, useRouteError, type LoaderFunctionArgs } from 'react-router';
import { api } from '@/api/client';
import { itineraryApi } from '@/api/itinerary';
import { ChapterList } from '@/components/editor/ChapterList';
import { EditorMap } from '@/components/editor/EditorMap';
import { EditorStoreProvider } from '@/components/editor/EditorStoreProvider';
import { LeaveGuard, SaveControls } from '@/components/editor/SaveControls';
import { TripForm } from '@/components/editor/TripForm';
import { MessagePage } from '@/components/MessagePage';
import { linkClass } from '@/components/SiteHeader';
import { initAuth, useAuth } from '@/lib/auth';
import type { ItineraryDocument } from '@/lib/editor';
import type { TripDetails } from '@/lib/tripPatch';

interface LoadedEditor {
  trip: TripDetails;
  document: ItineraryDocument;
  /** ETag del itinerario, el que va en `If-Match` al guardarlo. */
  version: string;
}

/** Pide el viaje y su itinerario a la vez. Sin sesión, al login con el retorno a esta página. */
export async function loader({ params, request }: LoaderFunctionArgs): Promise<LoadedEditor> {
  await initAuth();
  if (useAuth.getState().status !== 'authenticated') {
    const url = new URL(request.url);
    throw redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  }
  const path = { id: params['id'] ?? '' };
  const [trip, itinerary] = await Promise.all([
    api.GET('/api/v1/trips/{id}', { params: { path }, signal: request.signal }),
    api.GET('/api/v1/trips/{id}/itinerary', { params: { path }, signal: request.signal }),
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
  return { trip: trip.data, document: itinerary.data, version };
}

export function TripEditorPage() {
  const { id = '' } = useParams();
  const { trip, document, version } = useLoaderData<LoadedEditor>();
  const [title, setTitle] = useState(trip.title);
  const itinerary = useMemo(() => itineraryApi(id), [id]);

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <EditorStoreProvider key={id} document={document} version={version}>
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-6 py-3">
          <div className="flex flex-col gap-1">
            <Link to="/mis-viajes" className={linkClass}>
              Volver a Mis viajes
            </Link>
            <h1 className="font-serif text-2xl font-medium text-title">{title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {/* Con cambios sin guardar, LeaveGuard pregunta antes de salir. */}
            <Link to={`/mis-viajes/${id}/ver`} className={linkClass}>
              Ver en el visor
            </Link>
            <SaveControls api={itinerary} />
          </div>
        </header>
        <LeaveGuard />
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="thin-scroll flex flex-col gap-6 overflow-y-auto px-6 py-6 lg:w-[28rem] lg:shrink-0 xl:w-[34rem]">
            <TripForm trip={trip} onSaved={(saved) => setTitle(saved.title)} />
            <ChapterList />
          </div>
          <div data-testid="editor-map-slot" className="min-h-64 flex-1 border-t border-hairline lg:min-h-0 lg:border-t-0 lg:border-l">
            <EditorMap />
          </div>
        </div>
      </div>
    </EditorStoreProvider>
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
  return <MessagePage title="No se ha podido cargar el editor">Prueba de nuevo en unos minutos.</MessagePage>;
}
