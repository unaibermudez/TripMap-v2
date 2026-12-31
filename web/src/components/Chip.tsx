export type ChipTone = 'neutral' | 'accent' | 'ok' | 'warn';

const TONE: Record<ChipTone, string> = {
  neutral: 'border-line text-body',
  accent: 'border-accent/45 text-accent',
  ok: 'border-ok/40 text-ok',
  warn: 'border-warn/45 text-warn',
};

/** Etiqueta corta en mayúsculas: estado, tipo o visibilidad. */
export function Chip({ tone = 'neutral', children }: { tone?: ChipTone; children: string }) {
  return (
    <span className={`inline-flex min-h-6 items-center rounded-sm border px-2 py-1 font-mono text-[11px] leading-none font-medium tracking-wider uppercase ${TONE[tone]}`}>
      {children}
    </span>
  );
}
