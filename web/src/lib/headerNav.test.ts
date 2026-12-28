import { describe, expect, it } from 'vitest';
import { avatarInitial, currentSection } from '@/lib/headerNav';

describe('currentSection', () => {
  it('la portada no marca ninguna entrada', () => {
    expect(currentSection('/')).toBeNull();
  });

  it('Mis viajes cubre la lista y sus subpáginas, pero no un prefijo parecido', () => {
    expect(currentSection('/mis-viajes')).toBe('mis-viajes');
    expect(currentSection('/mis-viajes/7/editar')).toBe('mis-viajes');
    expect(currentSection('/mis-viajes-viejos')).toBeNull();
  });

  it('las demás páginas no marcan ninguna', () => {
    expect(currentSection('/mi-cuenta')).toBeNull();
    expect(currentSection('/t/islandia')).toBeNull();
  });
});

describe('avatarInitial', () => {
  it('es la primera letra en mayúscula', () => {
    expect(avatarInitial('ana@example.com')).toBe('A');
    expect(avatarInitial('  ñandú@example.com')).toBe('Ñ');
  });

  it('no parte un carácter fuera del plano básico y tolera el vacío', () => {
    expect(avatarInitial('😀@example.com')).toBe('😀');
    expect(avatarInitial('')).toBe('?');
  });
});
