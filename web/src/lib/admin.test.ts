import { describe, expect, it } from 'vitest';
import { publishedTripLine, userAction } from '@/lib/admin';

describe('publishedTripLine', () => {
  it('une tipo, visibilidad, destacado y fecha', () => {
    expect(publishedTripLine({ id: '1', title: 'x', kind: 'TEMPLATE', visibility: 'PUBLIC', featured: true, updatedAt: '2026-04-12T10:00:00Z' })).toBe(
      'Plantilla · Público · destacado · 12 abr 2026',
    );
  });

  it('omite «destacado» si no lo es', () => {
    expect(publishedTripLine({ id: '1', title: 'x', kind: 'JOURNEY', visibility: 'LINK', featured: false, updatedAt: '2026-04-12T10:00:00Z' })).toBe(
      'Viaje · Con enlace · 12 abr 2026',
    );
  });
});

describe('userAction', () => {
  it('desactiva una cuenta activa y reactiva una desactivada', () => {
    expect(userAction({ disabled: false })).toEqual({ label: 'Desactivar', action: 'disable' });
    expect(userAction({ disabled: true })).toEqual({ label: 'Reactivar', action: 'enable' });
  });
});
