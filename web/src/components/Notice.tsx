import type { ReactNode } from 'react';
import { noticeClasses, noticeRole, type NoticeTone } from '@/lib/noticeClass';

/** Aviso en línea: `role="alert"` para errores y `role="status"` para el resto. */
export function Notice({ tone, children }: { tone: NoticeTone; children: ReactNode }) {
  return (
    <p role={noticeRole(tone)} className={noticeClasses(tone)}>
      {children}
    </p>
  );
}
