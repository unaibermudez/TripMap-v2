import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, type TripView } from '@/api/client';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Notice } from '@/components/Notice';
import type { components } from '@/api/schema';
import { isUndivided } from '@/lib/defaultChapter';
import { initAuth, useAuth } from '@/lib/auth';
import { authorName } from '@/lib/author';
import { chapterSchedule, isIsoDate, toRequest, validateDuplicate } from '@/lib/duplicate';
import { readCopyIntent, withCopyIntent, type CopyIntent } from '@/lib/intent';
import { parseProblem, problemMessage } from '@/lib/problem';
import { needsProfile } from '@/lib/profile';
import { useProviders } from '@/lib/providers';

/**
 * «Copiar y editar» un viaje público, con o sin sesión. `request(slug)` abre el diálogo y `dialog` es lo
 * que hay que pintar en la página. Si la URL trae la intención (se vuelve de entrar, o es un enlace
 * guardado), se abre solo, con la fecha puesta; la copia no se crea hasta que se confirma.
 */
export function useDuplicate(): { request: (slug: string) => void; dialog: ReactNode } {
  const navigate = useNavigate();
  const [open, setOpen] = useState<CopyIntent | null>(() => readCopyIntent(window.location.search));

  function request(slug: string): void {
    setOpen({ slug, startDate: '' });
  }

  function close(): void {
    setOpen(null);
    // De `window` y no del router: el visor escribe `?stop=` por fuera de él.
    const { search, hash } = window.location;
    if (readCopyIntent(search) !== null) {
      void navigate({ search: withCopyIntent(search, null), hash }, { replace: true, preventScrollReset: true });
    }
  }

  // Solo está en el DOM mientras está abierto: el visor tiene otro `<dialog>` (la galería) y los dos
  // no deben convivir.
  return { request, dialog: open === null ? null : <DuplicateContent key={open.slug} intent={open} onClose={close} /> };
}

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; source: components['schemas']['PublicTripView'] };

function DuplicateContent({ intent: { slug, startDate: initialDate }, onClose }: { intent: CopyIntent; onClose: () => void }) {
  const navigate = useNavigate();
  const status = useAuth((s) => s.status);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(initialDate);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Con la copia hecha, el diálogo sigue en pantalla mientras carga: ni se cierra ni se reenvía.
  const [created, setCreated] = useState(false);
  const formId = useId();

  useEffect(() => {
    void initAuth();
  }, []);

  // Sin @usuario no se copia: con la intención en la URL, la puerta del perfil pide el nombre y al volver se abre otra vez.
  const missingProfile = useAuth((s) => needsProfile(s.user));
  useEffect(() => {
    if (!missingProfile) return;
    const { search, hash } = window.location;
    void navigate({ search: withCopyIntent(search, { slug, startDate }), hash }, { replace: true, preventScrollReset: true });
  }, [missingProfile, navigate, slug, startDate]);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .GET('/api/v1/public/trips/{slug}', { params: { path: { slug } }, signal: controller.signal })
      .then(({ data }) => {
        if (data === undefined) setLoaded({ kind: 'failed' });
        else {
          setLoaded({ kind: 'ready', source: data });
          setTitle(data.title);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ kind: 'failed' });
      });
    return () => controller.abort();
  }, [slug]);

  async function submit(event: FormEvent, sourceId: string): Promise<void> {
    event.preventDefault();
    const invalid = validateDuplicate({ title, startDate });
    setFields(invalid);
    if (Object.keys(invalid).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: body } = await api.POST('/api/v1/trips/{id}/duplicate', {
        params: { path: { id: sourceId } },
        body: toRequest({ title, startDate }),
      });
      if (data === undefined) {
        const problem = parseProblem(body);
        setFields(problem.fields);
        setError(problemMessage(problem, 'No se ha podido crear la copia.'));
        setBusy(false);
        return;
      }
      setCreated(true);
      // La intención ya está cumplida: «Atrás» no debe volver a abrir la hoja.
      const { pathname, search, hash } = window.location;
      window.history.replaceState(window.history.state, '', `${pathname}${withCopyIntent(search, null)}${hash}`);
      void navigate(`/mis-viajes/${data.id}/ver`, { state: { copied: true } });
    } catch {
      setError('No se ha podido conectar. Inténtalo de nuevo.');
      setBusy(false);
    }
  }

  if (loaded.kind === 'loading' || status === 'unknown') {
    return (
      <Dialog sheet open onClose={onClose} title="Copiar y editar" actions={<Button onClick={onClose}>Cancelar</Button>}>
        <p role="status">Cargando el viaje…</p>
      </Dialog>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <Dialog
        sheet
        open
        onClose={onClose}
        title="Copiar y editar"
        actions={
          <Button variant="primary" onClick={onClose}>
            Cerrar
          </Button>
        }
      >
        <Notice tone="error">No se ha podido leer el viaje.</Notice>
      </Dialog>
    );
  }

  const { source } = loaded;
  const chapters = source.itinerary.chapters;
  const stops = chapters.reduce((total, chapter) => total + chapter.stops.length, 0);
  const dateField = (
    <Field label="¿Qué día empiezas?" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} error={fields['startDate']} />
  );
  const schedule = <Schedule chapters={chapters} startDate={startDate} />;
  // Solo una idea se copia entera: de cualquier otro viaje, la ruta, y no lo que cuenta su autor.
  let routeNote: string | undefined;
  if (!source.idea) {
    const author = authorName(source);
    const route = stops === 1 ? 'la parada con su día' : `las ${stops} paradas con sus días`;
    routeNote = `Te llevas la ruta y ${route}. Las fotos y el relato ${author === undefined ? '' : `son de ${author} y `}se quedan en ${author === undefined ? 'el viaje original' : 'su viaje'}.`;
  }

  if (status === 'anonymous') {
    return <GuestContent slug={slug} title={source.title} note={routeNote} startDate={startDate} onClose={onClose} dateField={dateField} schedule={schedule} />;
  }

  return (
    <Dialog
      sheet
      open
      {...(created ? {} : { onClose })}
      title={`Tu copia de ${source.title}`}
      description={`${routeNote ?? (stops === 1 ? 'La parada, con su texto y sus fotos.' : `Las ${stops} paradas, con sus textos y fotos.`)} Solo la ves tú.`}
      actions={
        <Button variant="primary" type="submit" form={formId} disabled={busy}>
          Crear mi copia
        </Button>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e, source.id)} noValidate className="flex flex-col gap-3">
        <Field label="Nombre" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={fields['title']} />
        {dateField}
        {schedule}
        <FormError message={error} />
      </form>
    </Dialog>
  );
}

/** Las fechas de cada capítulo con el día 1 elegido. */
function Schedule({ chapters, startDate }: { chapters: TripView['itinerary']['chapters']; startDate: string }) {
  return (
    <div aria-live="polite" className="shrink-0 rounded-xl bg-white/[0.04] px-3.5 py-1">
      {!isIsoDate(startDate) ? (
        <p className="py-2.5 text-sm text-muted">{isUndivided(chapters) ? 'Elige el día 1 y verás las fechas del viaje.' : 'Elige el día 1 y verás las fechas de cada capítulo.'}</p>
      ) : (
        <ul className="divide-y divide-hairline text-sm">
          {chapterSchedule(chapters, startDate).map((chapter) => (
            <li key={chapter.title} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block text-title">{isUndivided(chapters) ? 'Todo el viaje' : chapter.title}</span>
                <span className="block text-xs text-muted first-letter:uppercase">{chapter.days}</span>
              </span>
              <span className="shrink-0 font-semibold text-title tabular-nums">{chapter.dates}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface GuestContentProps {
  slug: string;
  title: string;
  note: string | undefined;
  startDate: string;
  onClose: () => void;
  dateField: ReactNode;
  schedule: ReactNode;
}

/** Sin sesión: se ven las fechas igual, y lo que se puede hacer depende de si el registro está abierto. */
function GuestContent({ slug, title, note, startDate, onClose, dateField, schedule }: GuestContentProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const providers = useProviders();
  const [shared, setShared] = useState<'copied' | 'failed' | null>(null);

  const intent = { slug, startDate };
  const link = `${window.location.origin}/t/${encodeURIComponent(slug)}${withCopyIntent('', intent)}`;
  // A dónde volver después de entrar: esta página, con el diálogo y la fecha.
  const back = encodeURIComponent(`${location.pathname}${withCopyIntent(window.location.search, intent)}`);
  const enter = () => void navigate(`/login?next=${back}`);

  async function save(): Promise<void> {
    setShared(null);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url: link });
        return;
      } catch (error) {
        // Cerrar la hoja de compartir no es un fallo.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setShared('copied');
    } catch {
      setShared('failed');
    }
  }

  let actions: ReactNode = null;
  if (providers?.registration === true) {
    actions = (
      <>
        <Button onClick={enter}>Ya tengo cuenta: entrar</Button>
        <Button variant="primary" onClick={() => void navigate(`/registro?next=${back}`)} className="max-md:order-first">
          Crear cuenta
        </Button>
      </>
    );
  } else if (providers !== null) {
    actions = (
      <>
        <Button onClick={enter}>Ya tengo cuenta: entrar</Button>
        <Button variant="primary" onClick={() => void save()} className="max-md:order-first">
          Guardar el enlace
        </Button>
      </>
    );
  }

  return (
    <Dialog sheet open onClose={onClose} title={`${title}, con tus fechas`} actions={actions}>
      <div className="flex flex-col gap-3">
        {note !== undefined && <p className="text-sm text-body">{note}</p>}
        {dateField}
        {schedule}
      </div>
      {providers?.registration === false && (
        <p className="shrink-0 border-l-[3px] border-warn pl-3 text-sm [@media(max-height:600px)]:order-first">
          <strong className="block font-semibold text-title">Ahora mismo no se pueden crear cuentas.</strong>
          Mira tus fechas y guárdate el enlace. Si ya tienes cuenta, entra y la copia se crea con ellas.
        </p>
      )}
      {shared === 'copied' && (
        <p role="status" className="shrink-0 text-ok">
          Enlace copiado.
        </p>
      )}
      {shared === 'failed' && <Field label="Copia este enlace" readOnly value={link} onFocus={(e) => e.target.select()} />}
    </Dialog>
  );
}
