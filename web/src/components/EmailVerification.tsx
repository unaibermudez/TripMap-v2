import { useState, type ReactNode } from 'react';
import { resendVerificationEmail } from '@/api/emailVerification';
import { resendOutcome, type ResendOutcome } from '@/lib/emailVerification';
import { buttonClass } from '@/components/SiteHeader';
import { useAuth } from '@/lib/auth';

type Tone = 'ok' | 'warn' | 'info';

const TONE: Record<Tone, string> = {
  ok: 'border-[#7fd1c4]',
  warn: 'border-[#e8c37a]',
  info: 'border-hairline',
};

/** Aviso con título: verde «hecho», ámbar «ojo» o neutro. */
export function Notice({ tone, title, children }: { tone: Tone; title: string; children?: ReactNode }) {
  return (
    <div role={tone === 'warn' ? 'alert' : 'status'} className={`flex flex-col gap-1.5 rounded-xl border bg-white/[0.04] p-3.5 text-sm text-body ${TONE[tone]}`}>
      <span className="font-semibold text-title">{title}</span>
      {children}
    </div>
  );
}

export type ResendState = 'idle' | 'sending' | ResendOutcome;

/** El reenvío del correo de verificación: 202 lo da por enviado y 429 por limitado (3 por hora). */
export function useResend(): { state: ResendState; resend: () => Promise<void> } {
  const [state, setState] = useState<ResendState>('idle');
  async function resend(): Promise<void> {
    setState('sending');
    setState(resendOutcome((await resendVerificationEmail()).status));
  }
  return { state, resend };
}

export function ResendButton({ state, onResend }: { state: ResendState; onResend: () => void }) {
  return (
    <button type="button" className={buttonClass} disabled={state === 'sending' || state === 'sent'} onClick={onResend}>
      Reenviar correo
    </button>
  );
}

const LIMITED = 'Ya has pedido tres correos esta hora';

/** El aviso de un 403 `email-not-verified`, en el sitio donde ocurrió (d1 a d4). */
export function VerifyNotice({ title }: { title: string }) {
  const email = useAuth((s) => s.user?.email);
  const { state, resend } = useResend();
  if (state === 'sent') {
    return (
      <Notice tone="ok" title="Te hemos enviado otro correo">
        Revisa tu bandeja de entrada y el correo no deseado.
      </Notice>
    );
  }
  if (state === 'limited') {
    return (
      <Notice tone="warn" title={LIMITED}>
        Inténtalo de nuevo dentro de un rato.
      </Notice>
    );
  }
  return (
    <Notice tone="warn" title={title}>
      <span>
        Te enviamos un correo a <b className="font-medium text-ui">{email ?? 'tu cuenta'}</b>. Ábrelo en este navegador y vuelve.
      </span>
      {state === 'error' ? <span className="text-red-300">No se ha podido reenviar el correo. Inténtalo de nuevo.</span> : null}
      <div>
        <ResendButton state={state} onResend={() => void resend()} />
      </div>
    </Notice>
  );
}

/** Franja fina de «Mis viajes» (d5): solo con la exigencia activa y la cuenta sin verificar. */
export function VerifyStrip() {
  const show = useAuth((s) => s.user !== null && s.user.emailVerificationRequired && !s.user.emailVerified);
  const { state, resend } = useResend();
  if (!show) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e8c37a] bg-white/[0.04] p-3.5 text-sm text-body">
      <span>
        {state === 'sent'
          ? 'Te hemos enviado otro correo. Revisa también el correo no deseado.'
          : state === 'limited'
            ? `${LIMITED}. Inténtalo de nuevo dentro de un rato.`
            : 'Confirma tu email para publicar y subir fotos.'}
      </span>
      <ResendButton state={state} onResend={() => void resend()} />
    </div>
  );
}
