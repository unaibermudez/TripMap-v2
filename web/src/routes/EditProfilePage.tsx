import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { api } from '@/api/client';
import type { components } from '@/api/schema';
import { Button, ButtonLink } from '@/components/Button';
import { FormError } from '@/components/Field';
import { FormPage } from '@/components/FormPage';
import { LoadingPage } from '@/components/MessagePage';
import { ProfileFields } from '@/components/ProfileFields';
import { TripThumb } from '@/components/TripThumb';
import { updateProfile, useAuth, type User } from '@/lib/auth';
import { parseProblem, problemMessage, problemType } from '@/lib/problem';
import { MAX_HIGHLIGHTS, profileFieldErrors, sameIds, saveSummary, toggleHighlight, type SaveOutcome } from '@/lib/profile';
import { thumbOf } from '@/lib/tripList';
import { useFocusFirstError } from '@/lib/useFocusFirstError';

type TripSummary = components['schemas']['TripSummary'];

interface Choices {
  /** Los viajes propios públicos, los únicos que se pueden destacar. */
  trips: TripSummary[];
  saved: string[];
}

async function loadChoices(signal: AbortSignal): Promise<Choices | null> {
  const [trips, highlights] = await Promise.all([
    api.GET('/api/v1/trips', { params: { query: { size: 100 } }, signal }),
    api.GET('/api/v1/me/highlights', { signal }),
  ]);
  if (trips.data === undefined || highlights.data === undefined) return null;
  const published = trips.data.items.filter((trip) => trip.visibility === 'PUBLIC');
  return { trips: published, saved: highlights.data.tripIds.filter((id) => published.some((trip) => trip.id === id)) };
}

/** El error al guardar los destacados, o `null` si han entrado. */
async function saveHighlights(tripIds: string[]): Promise<string | null> {
  try {
    const { data, error } = await api.PUT('/api/v1/me/highlights', { body: { tripIds } });
    if (data !== undefined) return null;
    return problemType(error)?.endsWith('invalid-request') === true
      ? 'Alguno de los viajes elegidos ya no es público. Recarga la página y vuelve a elegir.'
      : problemMessage(parseProblem(error), 'Inténtalo de nuevo.');
  } catch {
    return 'No se ha podido conectar. Inténtalo de nuevo.';
  }
}

function EditProfile({ user }: { user: User }) {
  const form = useRef<HTMLFormElement>(null);
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [username, setUsername] = useState(user.username ?? '');
  const [choices, setChoices] = useState<Choices | 'loading' | 'failed'>('loading');
  const [selected, setSelected] = useState<string[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstError(form, fields);

  useEffect(() => {
    const controller = new AbortController();
    loadChoices(controller.signal)
      .then((loaded) => {
        setChoices(loaded ?? 'failed');
        if (loaded !== null) setSelected(loaded.saved);
      })
      .catch(() => {
        if (!controller.signal.aborted) setChoices('failed');
      });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setFields({});
    setErrors([]);
    setDone(null);
    const failures: string[] = [];

    let profile: SaveOutcome = 'unchanged';
    if (displayName !== user.displayName || username !== user.username) {
      const result = await updateProfile({ displayName, username });
      if (result.ok) {
        profile = 'saved';
        // El servidor recorta el nombre y pasa el usuario a minúsculas.
        const saved = useAuth.getState().user;
        setDisplayName(saved?.displayName ?? displayName);
        setUsername(saved?.username ?? username);
      } else {
        profile = 'failed';
        const invalid = profileFieldErrors(result.body);
        setFields(invalid);
        if (Object.keys(invalid).length === 0) failures.push(problemMessage(parseProblem(result.body), 'Inténtalo de nuevo.'));
      }
    }

    let highlights: SaveOutcome = 'unchanged';
    if (typeof choices === 'object' && !sameIds(selected, choices.saved)) {
      const failure = await saveHighlights(selected);
      if (failure === null) {
        highlights = 'saved';
        setChoices({ ...choices, saved: selected });
      } else {
        highlights = 'failed';
        failures.push(failure);
      }
    }

    const summary = saveSummary(profile, highlights);
    if (summary.ok) setDone(summary.message);
    else setErrors([summary.message, ...failures]);
    setBusy(false);
  }

  return (
    <FormPage title="Editar perfil">
      <form ref={form} onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <ProfileFields displayName={displayName} username={username} onDisplayName={setDisplayName} onUsername={setUsername} errors={fields} />
        <p className="text-sm text-muted">Tu nombre y tu usuario son públicos. El correo no se enseña.</p>
        <Highlights choices={choices} selected={selected} onToggle={(id) => setSelected((current) => toggleHighlight(current, id))} />
        <FormError message={errors.length === 0 ? null : errors.join(' ')} />
        <p role="status" className="text-sm text-ok">
          {done}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="lg" type="submit" disabled={busy} className="rounded-full!">
            Guardar
          </Button>
          {user.username ? (
            <ButtonLink to={`/u/${user.username}`} variant="secondary" size="lg" className="rounded-full!">
              Ver mi perfil
            </ButtonLink>
          ) : null}
        </div>
        <p className="text-sm text-muted">
          Si cambias el usuario, el anterior queda reservado para ti y los enlaces antiguos a tu perfil dejan de funcionar.
        </p>
      </form>
    </FormPage>
  );
}

function Highlights({ choices, selected, onToggle }: { choices: Choices | 'loading' | 'failed'; selected: string[]; onToggle: (id: string) => void }) {
  return (
    <fieldset className="mt-2 flex min-w-0 flex-col">
      <legend className="font-serif text-[23px] text-title">Destacados</legend>
      {choices === 'loading' ? (
        <p role="status" className="mt-1 text-sm text-muted">
          Cargando tus viajes…
        </p>
      ) : choices === 'failed' ? (
        <p className="mt-1 text-sm text-error">No se han podido cargar tus viajes. Recarga la página para elegir los destacados.</p>
      ) : choices.trips.length === 0 ? (
        <p className="mt-1 text-sm text-muted">Todavía no tienes viajes públicos: cuando publiques uno, podrás destacarlo aquí.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted">Elige hasta dos viajes públicos para que salgan primero.</p>
          <ul className="mt-2">
            {choices.trips.map((trip) => {
              const checked = selected.includes(trip.id);
              const disabled = !checked && selected.length >= MAX_HIGHLIGHTS;
              return (
                <li key={trip.id} className="border-b border-hairline">
                  <label className={`flex items-center gap-3 py-2 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
                    <TripThumb thumb={thumbOf(trip)} className="size-[52px]" />
                    <span className="min-w-0 flex-1 break-words text-title">{trip.title}</span>
                    <input type="checkbox" checked={checked} disabled={disabled} onChange={() => onToggle(trip.id)} className="mr-1 size-[22px] shrink-0 accent-accent" />
                  </label>
                </li>
              );
            })}
          </ul>
          <p aria-live="polite" className="mt-2 text-sm text-muted">
            {selected.length} de {MAX_HIGHLIGHTS} elegidos
          </p>
        </>
      )}
    </fieldset>
  );
}

/** Ruta protegida: sin sesión, al login con el retorno a esta página. */
export function EditProfilePage() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const signingOut = useAuth((s) => s.signingOut);
  const location = useLocation();
  if (status === 'unknown') return <LoadingPage label="Cargando…" />;
  if (signingOut) return null;
  if (status === 'anonymous' || user === null) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  return <EditProfile user={user} />;
}
