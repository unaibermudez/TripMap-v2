import { describe, expect, it } from 'vitest';
import { editorTabs, tabKeyTarget } from '@/lib/tabKeys';

describe('tabKeyTarget', () => {
  it('las flechas mueven con vuelta al principio y al final', () => {
    expect(tabKeyTarget('ArrowRight', 0, 2)).toBe(1);
    expect(tabKeyTarget('ArrowRight', 1, 2)).toBe(0);
    expect(tabKeyTarget('ArrowLeft', 0, 2)).toBe(1);
    expect(tabKeyTarget('ArrowLeft', 1, 2)).toBe(0);
  });

  it('Inicio y Fin van a los extremos', () => {
    expect(tabKeyTarget('Home', 1, 2)).toBe(0);
    expect(tabKeyTarget('End', 0, 2)).toBe(1);
  });

  it('Escape, Tab y las demás teclas no son de las pestañas', () => {
    for (const key of ['Escape', 'Tab', 'a', 'Enter', 'ArrowDown', 'ArrowUp']) expect(tabKeyTarget(key, 0, 2)).toBeNull();
  });
});

describe('editorTabs', () => {
  it('la pestaña de propuestas solo existe con el panel abierto', () => {
    expect(editorTabs(false).map((tab) => tab.id)).toEqual(['list', 'map']);
    expect(editorTabs(true).map((tab) => tab.id)).toEqual(['list', 'map', 'proposals']);
  });
});
