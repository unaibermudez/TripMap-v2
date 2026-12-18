import { describe, expect, it } from 'vitest';
import { buttonClasses } from '@/lib/buttonClass';

describe('buttonClasses', () => {
  it('usa secundario y 40 px por defecto', () => {
    const c = buttonClasses();
    expect(c).toContain('bg-raised');
    expect(c).toContain('h-10');
  });

  it('el primario va en relleno claro con texto basalto', () => {
    expect(buttonClasses('primary')).toContain('bg-title text-basalt');
  });

  it('el peligro usa el color de error y su borde al 40 %', () => {
    const c = buttonClasses('danger');
    expect(c).toContain('text-error');
    expect(c).toContain('border-error/40');
  });

  it('el fantasma no lleva borde ni fondo', () => {
    const c = buttonClasses('ghost');
    expect(c).not.toContain('border');
    expect(c).not.toContain('bg-title');
  });

  it.each([
    ['sm', 'h-8'],
    ['md', 'h-10'],
    ['lg', 'h-12'],
  ] as const)('el tamaño %s mide %s', (size, height) => {
    expect(buttonClasses('secondary', size)).toContain(height);
  });

  it('todos tienen radio de 4 px, sans 14 px y peso 500, sin mayúsculas', () => {
    for (const v of ['primary', 'secondary', 'ghost', 'danger'] as const) {
      const c = buttonClasses(v);
      expect(c).toContain('rounded-sm');
      expect(c).toContain('text-sm font-medium');
      expect(c).not.toContain('uppercase');
      expect(c).not.toContain('font-mono');
    }
  });
});
