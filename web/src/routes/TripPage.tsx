import { useParams } from 'react-router';
import { App } from '@/components/App';
import { TripStoreProvider } from '@/components/TripStoreProvider';
import { islandia, islandiaGeometries } from '@/fixtures/islandia';

/** Hasta el slice 0.5 el único viaje es el fixture de Islandia; después vendrá de la API. */
const FIXTURES: Record<string, typeof islandia> = { 'islandia-2026': islandia };

export function TripPage() {
  const { slug = '' } = useParams();
  const trip = FIXTURES[slug];

  if (trip === undefined) {
    return (
      <main className="flex h-full items-center justify-center px-6 text-center text-body">
        No existe el viaje «{slug}».
      </main>
    );
  }

  return (
    // La `key` remonta el store al cambiar de viaje: hay un store por viaje.
    <TripStoreProvider key={slug} trip={trip}>
      <App geometries={islandiaGeometries} />
    </TripStoreProvider>
  );
}
