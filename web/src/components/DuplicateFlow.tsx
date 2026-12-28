import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, type TripView } from '@/api/client';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Notice } from '@/components/Notice';
import { initAuth, useAuth } from '@/lib/auth';
import { chapterSchedule, isIsoDate, toRequest, validateDuplicate } from '@/lib/duplicate';
import { parseProblem, problemMessage } from '@/lib/problem';

/**
 * «Copiar y editar» un itinerario. `request(slug)` lleva al login (y de vuelta a esta página) si no
 * hay sesión y, con ella, abre el diálogo; `dialog` es lo que hay que pintar en la página.
 */
export function useDuplicate(): { request: (slug: string) => void; dialog: ReactNode } {
  const navigate = useNavigate();
  const location = useLocation();
  const [slug, setSlug] = useState<string | null>(null);

  function request(target: string): void {
    void initAuth().then(() => {
      if (useAuth.getState().status === 'authenticated') setSlug(target);
      else void navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
    });
  }

  // Solo está en el DOM mientras está abierto: el visor tiene otro `<dialog>` (la galería) y los dos
  // no deben convivir.
  return { request, dialog: slug === null ? null : <DuplicateContent key={slug} slug={slug} onClose={() => setSlug(null)} /> };
}

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; template: TripView };

function DuplicateContent({ slug, onClose }: { slug: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  useEffect(() => {
    const controller = new AbortController();
    void api
      .GET('/api/v1/public/trips/{slug}', { params: { path: { slug } }, signal: controller.signal })
      .then(({ data }) => {
        if (data === undefined) setLoaded({ kind: 'failed' });
        else {
          setLoaded({ kind: 'ready', template: data });
          setTitle(data.title);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ kind: 'failed' });
      });
    return () => controller.abort();
  }, [slug]);

  async function submit(event: FormEvent, templateId: string): Promise<void> {
    event.preventDefault();
    const invalid = validateDuplicate({ title, startDate });
    setFields(invalid);
    if (Object.keys(invalid).length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: body } = await api.POST('/api/v1/trips/{id}/duplicate', {
        params: { path: { id: templateId } },
        body: toRequest({ title, startDate }),
      });
      if (data === undefined) {
        const problem = parseProblem(body);
        setFields(problem.fields);
        setError(problemMessage(problem, 'No se ha podido crear la copia.'));
        return;
      }
      void navigate(`/mis-viajes/${data.id}/ver`, { state: { copied: true } });
    } catch {
      setError('No se ha podido conectar. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (loaded.kind === 'loading') {
    return (
      <Dialog sheet open onClose={onClose} title="Copiar y editar" actions={<Button onClick={onClose}>Cancelar</Button>}>
        <p role="status">Cargando el itinerario…</p>
      </Dialog>
    );
  }
  if (loaded.kind === 'failed' || loaded.template.kind !== 'TEMPLATE') {
    const message =
      loaded.kind === 'failed'
        ? 'No se ha podido leer el itinerario.'
        : 'Este viaje no es un itinerario: solo se pueden copiar los itinerarios.';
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
        <Notice tone="error">{message}</Notice>
      </Dialog>
    );
  }

  const { template } = loaded;
  const chapters = template.itinerary.chapters;
  const stops = chapters.reduce((total, chapter) => total + chapter.stops.length, 0);
  const dateField = (
    <Field label="¿Qué día empiezas?" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} error={fields['startDate']} />
  );
  const schedule = <Schedule chapters={chapters} startDate={startDate} />;

  return (
    <Dialog
      sheet
      open
      onClose={onClose}
      title={`Tu copia de ${template.title}`}
      description={`${stops === 1 ? 'La parada, con su texto y sus fotos' : `Las ${stops} paradas, con sus textos y fotos`}. Solo la ves tú.`}
      actions={
        <Button variant="primary" type="submit" form={formId} disabled={busy}>
          Crear mi copia
        </Button>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e, template.id)} noValidate className="flex flex-col gap-3">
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
        <p className="py-2.5 text-sm text-muted">Elige el día 1 y verás las fechas de cada capítulo.</p>
      ) : (
        <ul className="divide-y divide-hairline text-sm">
          {chapterSchedule(chapters, startDate).map((chapter) => (
            <li key={chapter.title} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block text-title">{chapter.title}</span>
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
