import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, type TripView } from '@/api/client';
import { Field, FormError } from '@/components/Field';
import { buttonClass } from '@/components/SiteHeader';
import { initAuth, useAuth } from '@/lib/auth';
import { chapterSchedule, isIsoDate, toRequest, tripSchedule, validateDuplicate } from '@/lib/duplicate';
import { parseProblem, problemMessage } from '@/lib/problem';

/**
 * Duplicar una plantilla. `request(slug)` lleva al login (y de vuelta a esta
 * página) si no hay sesión y, con ella, abre el diálogo; `dialog` es lo que hay
 * que pintar en la página.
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

  return { request, dialog: <DuplicateDialog slug={slug} onClose={() => setSlug(null)} /> };
}

interface DuplicateDialogProps {
  slug: string | null;
  onClose: () => void;
}

/**
 * `<dialog>` nativo en modal, como el de compartir: foco atrapado, Esc cierra y el
 * foco vuelve al botón. Solo está en el DOM mientras está abierto: el visor tiene
 * otro `<dialog>` (la galería) y los dos no deben convivir.
 */
function DuplicateDialog({ slug, onClose }: DuplicateDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = slug !== null;

  // Al montarse se abre en modal. Cerrarlo con `close()` (y no solo desmontarlo)
  // es lo que devuelve el foco al botón que lo abrió.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, [open]);

  if (slug === null) return null;
  return (
    <dialog
      ref={ref}
      aria-label="Duplicar itinerario"
      onClose={onClose}
      className="plate m-auto w-[min(32rem,calc(100%-2rem))] max-w-none p-0 text-ui backdrop:bg-black/60"
    >
      <DuplicateContent key={slug} slug={slug} onClose={() => ref.current?.close()} />
    </dialog>
  );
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
      void navigate('/mis-viajes');
    } catch {
      setError('No se ha podido conectar. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  if (loaded.kind === 'loading') return <p role="status" className="p-6 text-body">Cargando el itinerario…</p>;
  if (loaded.kind === 'failed') {
    return (
      <div className="flex flex-col gap-4 p-6">
        <p role="alert" className="text-body">No se ha podido leer el itinerario.</p>
        <div className="flex justify-end">
          <button type="button" className={buttonClass} onClick={onClose}>Cerrar</button>
        </div>
      </div>
    );
  }

  const { template } = loaded;
  if (template.kind !== 'TEMPLATE') {
    return (
      <div className="flex flex-col gap-4 p-6">
        <p role="alert" className="text-body">Este viaje no es una plantilla: solo se pueden duplicar los itinerarios.</p>
        <div className="flex justify-end">
          <button type="button" className={buttonClass} onClick={onClose}>Cerrar</button>
        </div>
      </div>
    );
  }

  const chapters = template.itinerary.chapters;
  const dated = isIsoDate(startDate);
  const total = dated ? tripSchedule(chapters, startDate) : null;

  return (
    <form onSubmit={(e) => void submit(e, template.id)} noValidate className="flex flex-col gap-4 p-6" aria-label={`Duplicar ${template.title}`}>
      <div>
        <h2 className="font-serif text-2xl font-medium text-title">Duplicar «{template.title}»</h2>
        <p className="mt-1 text-sm text-secondary">Se copia entero y queda en Mis viajes, como privado. Después lo editas.</p>
      </div>
      <Field label="Nombre del viaje" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={fields['title']} />
      <Field label="Día 1" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} error={fields['startDate']} />

      <div aria-live="polite" className="rounded-xl border border-hairline bg-white/[0.03] px-4 py-1">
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
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass} onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="cursor-pointer rounded-[3px] bg-title px-4 py-2.5 font-mono text-xs tracking-[0.12em] text-basalt uppercase hover:bg-white disabled:opacity-50" disabled={busy}>
          Crear mi viaje
        </button>
      </div>
    </form>
  );
}
