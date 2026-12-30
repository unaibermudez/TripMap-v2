import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { useLocation, useNavigationType, useParams } from 'react-router';
import { api } from '@/api/client';
import { Button, ButtonLink } from '@/components/Button';
import { CatalogCard } from '@/components/CatalogCard';
import { useDuplicate } from '@/components/DuplicateFlow';
import { Field } from '@/components/Field';
import { LoadingPage, MessagePage } from '@/components/MessagePage';
import type { ProfileMapProps } from '@/components/ProfileMap';
import { PageShell } from '@/components/SiteHeader';
import { useAuth } from '@/lib/auth';
import { initials } from '@/lib/author';
import { fetchProfile, isPossibleUsername, profilePoints, profileStats, type PublicProfile } from '@/lib/publicProfile';
import { cardEntry, PAGE_SIZE, type PublicTrip } from '@/lib/publicTrips';
import { profileUrl, shareLink } from '@/lib/share';

/** Lo que se veía en cada entrada del historial, para que «atrás» vuelva al mismo sitio de la lista. */
const visited = new Map<string, { profile: PublicProfile; scroll: number }>();

/** La `key` estrena el estado con cada usuario: nunca se ven datos del perfil anterior. */
export function ProfilePage() {
  const { username = '' } = useParams();
  const entry = `${useLocation().key}:${username}`;
  return <Profile key={entry} entry={entry} username={username} />;
}

function Profile({ entry, username }: { entry: string; username: string }) {
  const back = useNavigationType() === 'POP';
  const [profile, setProfile] = useState<PublicProfile | 'loading' | 'missing' | 'failed'>(() => {
    if (!isPossibleUsername(username)) return 'missing';
    return (back ? visited.get(entry)?.profile : undefined) ?? 'loading';
  });

  useEffect(() => {
    if (!isPossibleUsername(username)) return;
    const controller = new AbortController();
    // Volviendo atrás ya hay algo que enseñar: si el refresco falla, se queda.
    const fail = () => setProfile((shown) => (typeof shown === 'object' ? shown : 'failed'));
    fetchProfile(async (page) => {
      const { data, response } = await api.GET('/api/v1/public/users/{username}', {
        params: { path: { username }, query: { page, size: PAGE_SIZE } },
        // La API deja cachear un minuto: sin revalidar, tras editar el perfil saldría el de antes.
        cache: 'no-cache',
        signal: controller.signal,
      });
      return { status: response.status, data };
    })
      .then((result) => (result === null ? fail() : setProfile(result)))
      .catch(() => {
        if (!controller.signal.aborted) fail();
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
  return <ProfileView profile={profile} entry={entry} />;
}

/** MapLibre pesa: se descarga con el perfil ya pintado, y solo si hay algún punto que enseñar. */
function useProfileMap(wanted: boolean, onFail: () => void) {
  const [component, setComponent] = useState<ComponentType<ProfileMapProps> | null>(null);
  useEffect(() => {
    if (!wanted) return;
    import('@/components/ProfileMap')
      .then((module) => setComponent(() => module.ProfileMap))
      .catch(onFail);
  }, [wanted, onFail]);
  return component;
}

/** Guarda por dónde va la lista y, al volver atrás, la deja donde estaba. */
function useRememberedScroll(entry: string, profile: PublicProfile) {
  const main = useRef<HTMLElement>(null);
  const back = useNavigationType() === 'POP';
  const latest = useRef(profile);
  useEffect(() => {
    latest.current = profile;
  });
  useLayoutEffect(() => {
    const scroller = main.current?.parentElement;
    if (!scroller) return;
    if (back) scroller.scrollTop = visited.get(entry)?.scroll ?? 0;
    const save = () => visited.set(entry, { profile: latest.current, scroll: scroller.scrollTop });
    save();
    scroller.addEventListener('scroll', save);
    return () => scroller.removeEventListener('scroll', save);
    // Solo al entrar: después manda quien se desplaza.
  }, [entry]);
  return main;
}

const COPIED_MS = 4000;

/** «Compartir perfil» con sus avisos: la copia hecha o, si no se puede, el enlace a mano. */
function useShareProfile({ username, displayName }: PublicProfile) {
  const [outcome, setOutcome] = useState<{ kind: 'copied' } | { kind: 'failed'; url: string } | null>(null);

  useEffect(() => {
    if (outcome?.kind !== 'copied') return;
    const timer = window.setTimeout(() => setOutcome(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const share = () => {
    setOutcome(null);
    const url = profileUrl(window.location.origin, username);
    void shareLink(navigator, { title: displayName, url }).then((result) => {
      if (result === 'copied') setOutcome({ kind: 'copied' });
      if (result === 'failed') setOutcome({ kind: 'failed', url });
    });
  };

  const button = (
    <Button variant="secondary" className="min-h-11 rounded-full!" onClick={share}>
      Compartir perfil
    </Button>
  );

  const notice = (
    <>
      {/* Siempre montado: un lector solo anuncia lo que cambia dentro. */}
      <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--safe-b,0px)+16px)] z-10 mx-auto max-w-[360px]">
        {outcome?.kind === 'copied' && (
          <p className="rounded-xl bg-title px-3.5 py-3 text-sm font-medium text-basalt shadow-[0_4px_16px_rgb(0_0_0/0.35)]">Enlace copiado</p>
        )}
        {outcome?.kind === 'failed' && <span className="sr-only">No se ha podido copiar. Copia el enlace a mano.</span>}
      </div>
      {outcome?.kind === 'failed' && (
        <div className="mt-4 max-w-[420px]">
          <Field label="Copia este enlace" readOnly autoFocus value={outcome.url} onFocus={(event) => event.target.select()} />
        </div>
      )}
    </>
  );

  return { button, notice };
}

function ProfileView({ profile, entry }: { profile: PublicProfile; entry: string }) {
  // Sin sesión resuelta no hay usuario: «Editar perfil» no asoma a quien no es.
  const own = useAuth((s) => s.status === 'authenticated' && s.user?.username === profile.username);
  const duplicate = useDuplicate();
  const sharing = useShareProfile(profile);
  const { highlights, trips } = profile;
  const main = useRememberedScroll(entry, profile);
  const [mapFailed, setMapFailed] = useState(false);
  const [failMap] = useState(() => () => setMapFailed(true));
  const points = profilePoints(trips.items);
  const withMap = points.length > 0 && !mapFailed;
  const ProfileMap = useProfileMap(withMap, failMap);

  const cards = (list: PublicTrip[]) => (
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((trip) => (
        <CatalogCard key={trip.id} entry={cardEntry(trip)} idea={trip.idea} onDuplicate={() => duplicate.request(trip.slug)} />
      ))}
    </div>
  );
  const heading = 'font-serif text-[23px] font-medium text-title md:text-[27px]';

  return (
    <PageShell>
      <main ref={main}>
        {withMap ? (
          // La altura está reservada desde el principio: al llegar el mapa nada salta.
          <div data-testid="profile-map" className="relative isolate h-[270px] bg-basalt md:h-[360px]">
            {ProfileMap === null ? null : <ProfileMap points={points} onFail={failMap} />}
          </div>
        ) : null}
        <div className="mx-auto max-w-[1100px] px-4 py-6 md:py-10">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-4 md:gap-x-5">
            <span aria-hidden="true" className="flex size-[84px] shrink-0 items-center justify-center rounded-full bg-raised-2 text-[28px] font-semibold text-title">
              {initials(profile.displayName)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="font-serif text-[29px] leading-tight font-medium wrap-anywhere text-title md:text-[38px]">{profile.displayName}</h1>
              <p className="mt-0.5 text-sm wrap-anywhere text-muted">@{profile.username}</p>
            </div>
            <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">
              {own ? (
                <ButtonLink to="/editar-perfil" variant="secondary" className="min-h-11 rounded-full!">
                  Editar perfil
                </ButtonLink>
              ) : null}
              {sharing.button}
            </div>
          </div>
          {sharing.notice}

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
        </div>
      </main>
      {duplicate.dialog}
    </PageShell>
  );
}
