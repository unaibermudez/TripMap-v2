import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { verifyEmail } from '@/api/emailVerification';
import { Notice, ResendButton, useResend } from '@/components/EmailVerification';
import { Button, ButtonLink } from '@/components/Button';
import { PageShell } from '@/components/SiteHeader';
import { initAuth, logout, refreshUser, useAuth } from '@/lib/auth';
import { clearPendingToken, loadPendingToken, savePendingToken, tokenFromSearch, verifyOutcome, type VerifyOutcome } from '@/lib/emailVerification';

type Phase = 'checking' | VerifyOutcome;

const LOGIN = '/login?next=/verificar-email';

/** El token de la URL o, si ya se quitó (recarga, vuelta del login), el guardado en esta pestaña. */
function initialToken(): string | null {
  return tokenFromSearch(window.location.search) ?? loadPendingToken(sessionStorage, Date.now());
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PageShell>
      <main className="mx-auto flex max-w-sm flex-col gap-5 px-6 pt-10 pb-16">
        <h1 className="font-serif text-3xl font-medium text-title">{title}</h1>
        {children}
      </main>
    </PageShell>
  );
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const [token] = useState(initialToken);
  const [phase, setPhase] = useState<Phase>(token === null ? 'invalid' : 'checking');
  const started = useRef(false);
  const { state: resendState, resend } = useResend();

  // El token sale de la URL al momento; para el reintento tras entrar queda en sessionStorage.
  useEffect(() => {
    const fromUrl = tokenFromSearch(window.location.search);
    if (fromUrl !== null) savePendingToken(sessionStorage, fromUrl, Date.now());
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function run(value: string): Promise<void> {
    setPhase('checking');
    // Con la sesión ya renovada: la cookie de refresh que viaja es la vigente, no una ya rotada.
    await initAuth();
    const { status: code, body } = await verifyEmail(value);
    const outcome = verifyOutcome(code, body);
    if (outcome === 'verified' || outcome === 'invalid') clearPendingToken(sessionStorage);
    if (outcome === 'verified') await refreshUser();
    setPhase(outcome);
  }

  useEffect(() => {
    // Una sola vez: el doble efecto de StrictMode gastaría el token y la segunda respuesta sería un 400.
    if (token === null || started.current || status === 'unknown') return;
    started.current = true;
    void run(token);
  }, [token, status]);

  async function enter(): Promise<void> {
    // Con la sesión de otra cuenta, /login rebotaría de vuelta: primero se sale de ella.
    if (status === 'authenticated') await logout();
    void navigate(LOGIN);
  }

  if (phase === 'checking') {
    return (
      <Shell title="Verificar el email">
        <p role="status" className="text-body">
          Confirmando tu email…
        </p>
      </Shell>
    );
  }
  if (phase === 'verified') {
    return (
      <Shell title="Email verificado">
        <Notice tone="ok" title={`Listo, ${user?.email ?? 'tu email'} está confirmado`}>
          Ya puedes publicar viajes y subir fotos.
        </Notice>
        <ButtonLink variant="primary" to="/mis-viajes">
          Ir a mis viajes
        </ButtonLink>
      </Shell>
    );
  }
  if (phase === 'needs-session') {
    return (
      <Shell title="Entra para confirmar tu email">
        <Notice tone="warn" title="Falta tu sesión">
          Por seguridad, el email solo se confirma desde una sesión de la cuenta a la que llegó el correo. Entra con ella y lo confirmamos al momento.
        </Notice>
        <Button variant="primary" type="button" onClick={() => void enter()}>
          Entrar
        </Button>
        <p className="text-sm text-secondary">El enlace sigue valiendo: no se ha gastado.</p>
      </Shell>
    );
  }
  if (phase === 'invalid') {
    const signedIn = status === 'authenticated';
    return (
      <Shell title="Este enlace ya no vale">
        {resendState === 'sent' ? (
          <Notice tone="ok" title="Te hemos enviado otro correo">
            Abre el enlace en este mismo navegador. Puede tardar unos minutos.
          </Notice>
        ) : resendState === 'limited' ? (
          <Notice tone="warn" title="Ya has pedido tres correos esta hora">
            Mira el correo no deseado o inténtalo de nuevo dentro de un rato.
          </Notice>
        ) : (
          <Notice tone="warn" title="Caducó o ya se usó">
            {signedIn
              ? 'Los enlaces para confirmar el email duran 48 horas y solo sirven una vez.'
              : 'Entra en tu cuenta para pedir otro correo de confirmación.'}
          </Notice>
        )}
        {signedIn ? (
          <ResendButton state={resendState} onResend={() => void resend()} />
        ) : (
          <ButtonLink variant="primary" to={LOGIN}>
            Entrar
          </ButtonLink>
        )}
      </Shell>
    );
  }
  return (
    <Shell title="Verificar el email">
      <Notice tone="warn" title={phase === 'limited' ? 'Demasiados intentos' : 'No se ha podido confirmar el email'}>
        {phase === 'limited' ? 'Espera un rato y vuelve a intentarlo.' : 'Inténtalo de nuevo en un momento.'}
      </Notice>
      <Button variant="primary" type="button" onClick={() => token !== null && void run(token)}>
        Reintentar
      </Button>
    </Shell>
  );
}
