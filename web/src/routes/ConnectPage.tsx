import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  approveConnection,
  cancelConnection,
  fetchConnectionRequest,
  type AnswerResult,
  type ConnectionPermissions,
  type ConnectionRequest,
  type RequestResult,
} from '@/api/connections';
import { Button } from '@/components/Button';
import { FormError } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { LoadingPage, MessagePage } from '@/components/MessagePage';
import { Notice } from '@/components/Notice';
import { SessionOnly } from '@/components/SessionOnly';
import { PageShell } from '@/components/SiteHeader';
import { clearLocalSession, useAuth } from '@/lib/auth';
import { connectionRequestId, returnText, safeRedirect } from '@/lib/connections';
import { useProviders } from '@/lib/providers';

const TO_TRIPS = { to: '/mis-viajes', label: 'Ir a Mis viajes' };

function Expired({ focusTitle = false }: { focusTitle?: boolean }) {
  return (
    <MessagePage title="Esta solicitud ha caducado" back={TO_TRIPS} focusTitle={focusTitle}>
      No se ha conectado nada. Vuelve a tu asistente y empieza la conexión otra vez: tienes 10 minutos para aprobarla.
    </MessagePage>
  );
}

function Unavailable() {
  return (
    <MessagePage title="No se ha podido abrir la solicitud" back={TO_TRIPS} retry>
      Comprueba tu conexión e inténtalo de nuevo.
    </MessagePage>
  );
}

function Permission({ title, children, checked, onChange }: { title: string; children: ReactNode; checked: boolean; onChange: (checked: boolean) => void }) {
  const titleId = useId();
  const textId = useId();
  return (
    <label className="flex cursor-pointer items-start gap-3 border-b border-hairline py-2.5">
      <input
        type="checkbox"
        aria-labelledby={titleId}
        aria-describedby={textId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-[22px] shrink-0 cursor-pointer accent-accent"
      />
      <span className="min-w-0 text-sm leading-[1.35]">
        <span id={titleId} className="block font-semibold text-title">
          {title}
        </span>
        <span id={textId} className="block text-muted">
          {children}
        </span>
      </span>
    </label>
  );
}

const ERRORS = {
  approve: 'No se ha podido conectar. Comprueba tu conexión e inténtalo de nuevo.',
  cancel: 'No se ha podido cancelar. Comprueba tu conexión e inténtalo de nuevo.',
  full: 'Ya tienes demasiados asistentes conectados. Desconecta alguno en Mi cuenta y vuelve a intentarlo.',
  session: 'Para conectar un asistente tienes que volver a entrar. La solicitud se conserva.',
};

const ACTION = 'h-auto! min-h-12 w-full py-1 whitespace-normal! aria-disabled:cursor-progress aria-disabled:opacity-50 sm:flex-1';

function Consent({ id, request, email }: { id: string; request: ConnectionRequest; email: string }) {
  const [permissions, setPermissions] = useState<ConnectionPermissions>({ publish: false, delete: false });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSession, setNeedsSession] = useState(false);
  const [expired, setExpired] = useState(false);
  // El estado tarda un pintado en llegar: la referencia es la que para el segundo toque.
  const sent = useRef(false);
  const again = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (needsSession) again.current?.focus();
  }, [needsSession]);

  async function send(action: 'approve' | 'cancel', call: () => Promise<AnswerResult>): Promise<void> {
    if (sent.current) return;
    sent.current = true;
    setSending(true);
    setError(null);
    const result = await call();
    if (result.kind === 'ok' && safeRedirect(result.redirectTo)) {
      // Sin entrada en el historial: la solicitud ya está gastada y «atrás» no debe volver a ella.
      window.location.replace(result.redirectTo);
      return;
    }
    sent.current = false;
    setSending(false);
    if (result.kind === 'expired') setExpired(true);
    else if (result.kind === 'needs-session') setNeedsSession(true);
    else setError(result.kind === 'full' ? ERRORS.full : ERRORS[action]);
  }

  if (expired) return <Expired focusTitle />;

  return (
    <PageShell>
      <main className="mx-auto flex w-full max-w-[470px] flex-col gap-4 px-5 pt-4 pb-12 sm:pt-8">
      <h1 className="font-serif text-[1.6875rem] leading-tight font-medium text-title sm:text-4xl">Conectar un asistente</h1>
      <div className="flex flex-col gap-2 rounded-lg border border-hairline bg-plate px-4 py-3 sm:py-4">
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="text-ok">
            <Icon name="shield" size={18} />
          </span>
          <strong className="min-w-0 font-mono font-medium break-all text-title">{request.clientHost}</strong>
          <span className="min-w-0 text-sm break-words text-muted">se presenta como «{request.clientName}»</span>
        </p>
        <dl className="flex flex-col gap-0.5 text-sm">
          {[
            ['Volverás a', returnText(request.redirectHost, request.local)],
            ['Tu cuenta', email],
          ].map(([term, value]) => (
            // Con la letra grande el dato baja de línea en vez de quedarse en una columna de dos letras.
            <div key={term} className="flex flex-wrap gap-x-3">
              <dt className="w-[4.5rem] text-muted">{term}</dt>
              <dd className="min-w-0 flex-1 basis-32 break-words text-title">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {request.local ? <Notice tone="warn">Es un programa de este ordenador. Continúa solo si acabas de iniciar tú la conexión.</Notice> : null}
      <section aria-labelledby="always-title" className="flex flex-col gap-1">
        <h2 id="always-title" className="text-sm font-semibold text-title">
          Podrá siempre
        </h2>
        <ul className="text-sm text-body">
          {['Leer tus viajes, también los privados', 'Crear viajes nuevos, que solo ves tú', 'Editar los viajes que solo ves tú'].map((text) => (
            <li key={text} className="flex items-start gap-2">
              <span className="mt-0.5 text-ok">
                <Icon name="check" size={14} />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </section>
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-semibold text-title">Además, si quieres</legend>
        <div className="border-t border-hairline">
          <Permission title="Publicar y compartir" checked={permissions.publish} onChange={(publish) => setPermissions((p) => ({ ...p, publish }))}>
            Cambiar quién ve tus viajes, crear y quitar enlaces y editar los que ya ven otros.
          </Permission>
          <Permission title="Borrar viajes" checked={permissions.delete} onChange={(remove) => setPermissions((p) => ({ ...p, delete: remove }))}>
            Solo a la papelera: puedes recuperarlos durante 30 días.
          </Permission>
        </div>
      </fieldset>
      <p className="text-[13px] leading-snug text-muted">
        Lo que lea de tus viajes llega a ese asistente, que lo trata según sus condiciones. Puedes desconectarlo cuando quieras en Mi cuenta.
      </p>
      <p className="text-sm font-semibold text-title">Aprueba solo si lo acabas de pedir tú.</p>
      <FormError message={needsSession ? ERRORS.session : error} />
      {/* Sin formulario ni foco inicial: Intro no conecta nada por su cuenta. En móvil, la acción principal arriba. */}
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button className={ACTION} aria-disabled={sending} onClick={() => void send('cancel', () => cancelConnection(id))}>
          Cancelar
        </Button>
        {needsSession ? (
          // Sin sesión local, `SessionOnly` lleva a entrar con la vuelta a esta misma solicitud.
          <Button ref={again} variant="primary" className={ACTION} onClick={clearLocalSession}>
            Volver a entrar
          </Button>
        ) : (
          <Button variant="primary" className={ACTION} aria-disabled={sending} onClick={() => void send('approve', () => approveConnection(id, permissions))}>
            Conectar
          </Button>
        )}
      </div>
      </main>
    </PageShell>
  );
}

function Request({ id }: { id: string }) {
  const email = useAuth((s) => s.user?.email ?? '');
  const [result, setResult] = useState<RequestResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchConnectionRequest(id).then((found) => {
      if (!cancelled) setResult(found);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (result === null) return <LoadingPage label="Cargando…" />;
  if (result.kind === 'expired') return <Expired />;
  if (result.kind === 'failed') return <Unavailable />;
  return <Consent id={id} request={result.request} email={email} />;
}

/** El consentimiento para conectar un asistente de IA: a donde redirige `/oauth/authorize` (ADR 0011). */
export function ConnectPage() {
  const providers = useProviders();
  const [params] = useSearchParams();
  const id = connectionRequestId(params.get('solicitud'));
  if (providers === null) return <LoadingPage label="Cargando…" />;
  if (providers.failed) return <Unavailable />;
  if (!providers.mcp) return <MessagePage title="Página no encontrada" />;
  return <SessionOnly>{id === null ? <Expired /> : <Request key={id} id={id} />}</SessionOnly>;
}
