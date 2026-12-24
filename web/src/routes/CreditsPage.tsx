import { PageShell } from '@/components/SiteHeader';
import credits from '@/data/photo-credits.json';
import type { PhotoCredit, TripCredits } from '@/lib/photoCredits';

const TRIPS: TripCredits[] = credits;

function Credit({ photo }: { photo: PhotoCredit }) {
  return (
    <li className="flex flex-col gap-1 border-t border-hairline py-3">
      <a href={photo.source} className="text-accent underline">
        {photo.description}
      </a>
      <span className="text-sm text-muted">
        {photo.place}. Foto de {photo.author},{' '}
        {photo.licenseUrl === null ? (
          photo.license
        ) : (
          <a href={photo.licenseUrl} className="underline hover:text-title">
            {photo.license}
          </a>
        )}
      </span>
    </li>
  );
}

/** Autoría y licencia de las fotos de los itinerarios del catálogo, que salen de Wikimedia Commons. */
export function CreditsPage() {
  return (
    <PageShell>
      <main className="mx-auto flex w-full max-w-[42rem] flex-col gap-9 px-5 pt-10 pb-20 leading-relaxed text-body sm:px-6">
        <header className="flex flex-col gap-3">
          <h1 className="font-serif text-4xl leading-tight font-medium text-title">Créditos de las fotos</h1>
          <p>
            Las fotos de los itinerarios de inspiración proceden de Wikimedia Commons y conservan la licencia que eligió cada autor. Cada
            descripción enlaza con el original.
          </p>
          <p>Se han reducido de tamaño y se les han quitado los metadatos. En pantalla pueden verse recortadas para ajustarse al hueco.</p>
        </header>

        {TRIPS.map((trip) => (
          <section key={trip.trip} className="flex flex-col gap-3">
            <h2 className="font-serif text-2xl font-medium text-title">{trip.title}</h2>
            <ul className="flex flex-col wrap-anywhere">
              {trip.photos.map((photo) => (
                <Credit key={photo.id} photo={photo} />
              ))}
            </ul>
          </section>
        ))}
      </main>
    </PageShell>
  );
}
