import { describe, expect, it } from 'vitest';
import { menuKeyTarget } from '@/lib/menuKeys';

describe('menuKeyTarget', () => {
  it('las flechas recorren las entradas y dan la vuelta', () => {
    expect(menuKeyTarget('ArrowDown', 0, 3)).toBe(1);
    expect(menuKeyTarget('ArrowDown', 2, 3)).toBe(0);
    expect(menuKeyTarget('ArrowUp', 1, 3)).toBe(0);
    expect(menuKeyTarget('ArrowUp', 0, 3)).toBe(2);
  });

  it('Inicio y Fin van a los extremos', () => {
    expect(menuKeyTarget('Home', 2, 4)).toBe(0);
    expect(menuKeyTarget('End', 0, 4)).toBe(3);
  });

  it('Escape y Tab cierran el menú', () => {
    expect(menuKeyTarget('Escape', 1, 3)).toBe('close');
    expect(menuKeyTarget('Tab', 1, 3)).toBe('close');
  });

  it('el resto de teclas no son del menú', () => {
    expect(menuKeyTarget('a', 0, 3)).toBeNull();
    expect(menuKeyTarget('Enter', 0, 3)).toBeNull();
  });

  it('un menú sin entradas solo se cierra', () => {
    expect(menuKeyTarget('ArrowDown', -1, 0)).toBeNull();
    expect(menuKeyTarget('Escape', -1, 0)).toBe('close');
  });
});
