import { describe, expect, it } from 'vitest';
import { noticeClasses, noticeRole } from '@/lib/noticeClass';

describe('noticeRole', () => {
  it('anuncia los errores como alerta y el resto como estado', () => {
    expect(noticeRole('error')).toBe('alert');
    expect(noticeRole('warn')).toBe('status');
    expect(noticeRole('ok')).toBe('status');
  });
});

describe('noticeClasses', () => {
  it('usa el token de cada tono', () => {
    expect(noticeClasses('ok')).toContain('text-ok');
    expect(noticeClasses('warn')).toContain('border-warn/45');
    expect(noticeClasses('error')).toContain('text-error');
  });
});
