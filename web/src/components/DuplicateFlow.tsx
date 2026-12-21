import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, type TripView } from '@/api/client';
import { Field, FormError } from '@/components/Field';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Notice } from '@/components/Notice';
import { initAuth, useAuth } from '@/lib/auth';
import { chapterSchedule, isIsoDate, toRequest, tripSchedule, validateDuplicate } from '@/lib/duplicate';
import { parseProblem, problemMessage } from '@/lib/problem';

/**
 * Duplicar un itinerario. `request(slug)` lleva al login (y de vuelta a esta
 * página) si no hay sesión y, con ella, abre el diálogo; `dialog` es lo que hay
 * que pintar en la página. `onDuplicated` avisa de que se ha creado el viaje (en
 * Mis viajes, para recargar la lista: la navegación a la misma ruta no la recarga).
 */
export function useDuplicate(onDuplicated?: () => void): { request: (slug: string) => void; dialog: ReactNode } {
  const navigate = useNavigate();
  const location = useLocation();
  const [slug, setSlug] = useState<string | null>(null);

  function request(target: string): void {
    void initAuth().then(() => {
      if (useAuth.getState().status === 'authenticated') setSlug(target);
      else void navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
    });
  }

  return { request, dialog: <DuplicateDialog slug={slug} onClose={() => setSlug(null)} onDuplicated={onDuplicated} /> };
}

/**
 * El diálogo común. Solo está en el DOM mientras está abierto: el visor tiene
 * otro `<dialog>` (la galería) y los dos no deben convivir.
 */
function DuplicateDialog({ slug, onClose, onDuplicated }: { slug: string | null; onClose: () => void; onDuplicated: (() => void) | undefined }) {
  return slug === null ? null : <DuplicateContent key={slug} slug={slug} onClose={onClose} onDuplicated={onDuplicated} />;
}

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; template: TripView };

function DuplicateContent({ slug, onClose, onDuplicated }: { slug: string; onClose: () => void; onDuplicated: (() => void) | undefined }) {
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
        setError(problemMessage(problem, 'No se ha podido crear el viaje.'));
        return;
      }
      onClose();
      onDuplicated?.();
      void navigate('/mis-viajes');
    } catch {
      setError('No se ha podido conectar. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (loaded.kind === 'loading') {
    return (
      <Dialog open onClose={onClose} title="Duplicar itinerario" actions={<Button onClick={onClose}>Cancelar</Button>}>
        <p role="status">Cargando el itinerario…</p>
      </Dialog>
    );
  }
  if (loaded.kind === 'failed' || loaded.template.kind !== 'TEMPLATE') {
    const message =
      loaded.kind === 'failed'
        ? 'No se ha podido leer el itinerario.'
        : 'Este viaje no es un itinerario: solo se pueden duplicar los itinerarios.';
    return (
      <Dialog
        open
        onClose={onClose}
        title="Duplicar itinerario"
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
  const dated = isIsoDate(startDate);
  const total = dated ? tripSchedule(chapters, startDate) : null;

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Duplicar «${template.title}»`}
      description="Se copia entero y queda en Mis viajes, como privado. Después lo editas."
      actions={
        <>
          <Button type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={busy}>
            Crear mi viaje
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e, template.id)} noValidate className="flex flex-col gap-4">
        <Field label="Nombre del viaje" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={fields['title']} />
        <Field label="Día 1" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} error={fields['startDate']} />

        <div aria-live="polite" className="rounded-lg border border-hairline bg-white/[0.03] px-4 py-1">
          {dated && total !== null ? (
            <ul className="divide-y divide-hairline text-sm">
              {chapterSchedule(chapters, startDate).map((chapter) => (
                <li key={chapter.title} className="flex justify-between gap-3 py-2.5">
                  <span>
                    <span className="text-title">{chapter.title}</span> <span className="text-muted">· {chapter.days}</span>
                  </span>
                  <span className="font-mono text-xs text-title tabular-nums">{chapter.dates}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3 py-2.5">
                <span className="text-title">El viaje, de principio a fin</span>
                <span className="font-mono text-xs text-title tabular-nums">{total.dates}</span>
              </li>
            </ul>
          ) : (
            <p className="py-2.5 text-sm text-muted">Elige el día 1 y verás las fechas de cada capítulo.</p>
          )}
        </div>

        <FormError message={error} />
      </form>
    </Dialog>
  );
}
