import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { api } from '@/api/client';
import { ButtonLink } from '@/components/Button';
import { CatalogCard } from '@/components/CatalogCard';
import { useDuplicate } from '@/components/DuplicateFlow';
import { LoadingPage, MessagePage } from '@/components/MessagePage';
import { PageShell } from '@/components/SiteHeader';
import { useAuth } from '@/lib/auth';
import { initials } from '@/lib/author';
import { fetchProfile, profileStats, type PublicProfile } from '@/lib/publicProfile';
import { cardEntry, PAGE_SIZE, tripKind, type PublicTrip } from '@/lib/publicTrips';

/** La `key` estrena el estado con cada usuario: nunca se ven datos del perfil anterior. */
export function ProfilePage() {
  const { username = '' } = useParams();
  return <Profile key={username} username={username} />;
}

function Profile({ username }: { username: string }) {
  const [profile, setProfile] = useState<PublicProfile | 'loading' | 'missing' | 'failed'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetchProfile(async (page) => {
      const { data, response } = await api.GET('/api/v1/public/users/{username}', {
        params: { path: { username }, query: { page, size: PAGE_SIZE } },
        // La API deja cachear un minuto: sin revalidar, tras editar el perfil saldría el de antes.
        cache: 'no-cache',
        signal: controller.signal,
      });
      return { status: response.status, data };
    })
      .then((result) => setProfile(result ?? 'failed'))
      .catch(() => {
        if (!controller.signal.aborted) setProfile('failed');
      });
    return () => controller.abort();
  }, [username]);

  const name = typeof profile === 'object' ? `${profile.displayName} (@${profile.username})` : null;
  useEffect(() => {
    if (name === null) return;
    const previous = document.title;
    document.title = `${name} · TripMap`;
    return () => {
      document.title = previous;
    };
  }, [name]);

  if (profile === 'loading') return <LoadingPage label="Cargando el perfil…" />;
  if (profile === 'missing') return <MessagePage title="Perfil no encontrado">No hay ningún perfil público en esta dirección.</MessagePage>;
  if (profile === 'failed') {
    return (
      <MessagePage title="No se ha podido cargar el perfil" retry>
        Prueba de nuevo en unos minutos.
      </MessagePage>
    );
  }
  return <ProfileView profile={profile} />;
}

function ProfileView({ profile }: { profile: PublicProfile }) {
  // Sin sesión resuelta no hay usuario: «Editar perfil» no asoma a quien no es.
  const own = useAuth((s) => s.status === 'authenticated' && s.user?.username === profile.username);
  const duplicate = useDuplicate();
  const { highlights, trips } = profile;

  const cards = (list: PublicTrip[]) => (
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((trip) => (
        <CatalogCard key={trip.id} entry={cardEntry(trip)} kind={tripKind(trip)} onDuplicate={() => duplicate.request(trip.slug)} />
      ))}
    </div>
  );
  const heading = 'font-serif text-[23px] font-medium text-title md:text-[27px]';

  return (
    <PageShell>
      <main className="mx-auto max-w-[1100px] px-4 py-6 md:py-10">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-4 md:gap-x-5">
          <span aria-hidden="true" className="flex size-[84px] shrink-0 items-center justify-center rounded-full bg-raised-2 text-[28px] font-semibold text-title">
            {initials(profile.displayName)}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-[29px] leading-tight font-medium wrap-anywhere text-title md:text-[38px]">{profile.displayName}</h1>
            <p className="mt-0.5 text-sm wrap-anywhere text-muted">@{profile.username}</p>
          </div>
          {own ? (
            <div className="w-full sm:w-auto">
              <ButtonLink to="/editar-perfil" variant="secondary" className="min-h-11 rounded-full!">
                Editar perfil
              </ButtonLink>
            </div>
          ) : null}
        </div>

        <dl className="mt-6 flex flex-wrap gap-x-7 gap-y-3 md:gap-x-11">
          {profileStats(profile.stats).map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="font-serif text-[29px] leading-tight font-medium text-title md:text-4xl">{value}</dd>
            </div>
          ))}
        </dl>

        {highlights.length > 0 ? (
          <section aria-labelledby="highlights" className="mt-8">
            <h2 id="highlights" className={heading}>
              Destacados
            </h2>
            {cards(highlights)}
          </section>
        ) : null}

        <section aria-labelledby="trips" className="mt-8">
          <h2 id="trips" className={heading}>
            {highlights.length > 0 ? 'Todos sus viajes' : 'Sus viajes'}
          </h2>
          {trips.items.length > 0 ? (
            cards(trips.items)
          ) : own ? (
            <>
              <p className="mt-2 text-sm text-muted">Todavía no tienes viajes públicos. Cuando publiques uno, saldrá aquí.</p>
              <ButtonLink to="/mis-viajes" variant="secondary" className="mt-3 min-h-11 rounded-full!">
                Ir a Mis viajes
              </ButtonLink>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">Todavía no tiene viajes públicos.</p>
          )}
        </section>
      </main>
      {duplicate.dialog}
    </PageShell>
  );
}
