export type NoticeTone = 'ok' | 'warn' | 'error';

/** Los errores se anuncian al instante (`alert`); el resto, sin interrumpir (`status`). */
export function noticeRole(tone: NoticeTone): 'alert' | 'status' {
  return tone === 'error' ? 'alert' : 'status';
}

const TONES: Record<NoticeTone, string> = {
  ok: 'border-ok/45 bg-ok/[0.06] text-ok',
  warn: 'border-warn/45 bg-warn/[0.06] text-warn',
  error: 'border-error/45 bg-error/[0.06] text-error',
};

export function noticeClasses(tone: NoticeTone): string {
  return `rounded-sm border px-3 py-2 text-sm ${TONES[tone]}`;
}
