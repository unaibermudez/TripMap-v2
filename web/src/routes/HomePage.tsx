import { Link } from 'react-router';

export function HomePage() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="font-serif text-5xl font-medium text-title">TripMap</h1>
      <p className="max-w-md text-body">Viajes contados sobre un mapa, con su línea de tiempo.</p>
      <Link
        to="/t/islandia-2026"
        className="plate px-4 py-2.5 font-mono text-xs tracking-[0.12em] text-ui uppercase hover:text-title"
      >
        Islandia 2026
      </Link>
    </main>
  );
}
