import { describe, expect, it } from 'vitest';
import { userAction } from '@/lib/admin';

describe('userAction', () => {
  it('desactiva una cuenta activa y reactiva una desactivada', () => {
    expect(userAction({ disabled: false })).toEqual({ label: 'Desactivar', action: 'disable' });
    expect(userAction({ disabled: true })).toEqual({ label: 'Reactivar', action: 'enable' });
  });
});
