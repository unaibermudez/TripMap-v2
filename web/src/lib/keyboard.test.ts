import { describe, expect, it } from 'vitest';
import { keyAction, panelScroll, type KeyInput } from '@/lib/keyboard';

function key(name: string, modifiers: Partial<Omit<KeyInput, 'key'>> = {}): KeyInput {
  return { key: name, altKey: false, ctrlKey: false, metaKey: false, ...modifiers };
}

const closed = { isGalleryOpen: false, isOverview: false };
const open = { isGalleryOpen: true, isOverview: false };
const overview = { isGalleryOpen: false, isOverview: true };

describe('keyAction con la galería cerrada', () => {
  it('las flechas cambian de parada', () => {
    expect(keyAction(key('ArrowRight'), closed)).toBe('next');
    expect(keyAction(key('ArrowLeft'), closed)).toBe('prev');
  });

  it('Escape no hace nada', () => {
    expect(keyAction(key('Escape'), closed)).toBeNull();
  });
});

describe('keyAction en la vista general', () => {
  it('Escape sale de ella', () => {
    expect(keyAction(key('Escape'), overview)).toBe('exitOverview');
  });

  it('las flechas siguen cambiando de parada', () => {
    expect(keyAction(key('ArrowRight'), overview)).toBe('next');
    expect(keyAction(key('ArrowLeft'), overview)).toBe('prev');
  });

  it('con la galería abierta encima, Escape cierra la galería', () => {
    expect(keyAction(key('Escape'), { isGalleryOpen: true, isOverview: true })).toBe('closeGallery');
  });
});

describe('keyAction con la galería abierta', () => {
  it('las flechas cambian de foto', () => {
    expect(keyAction(key('ArrowRight'), open)).toBe('nextPhoto');
    expect(keyAction(key('ArrowLeft'), open)).toBe('prevPhoto');
  });

  it('Escape la cierra', () => {
    expect(keyAction(key('Escape'), open)).toBe('closeGallery');
  });
});

describe('keyAction con otras teclas o modificadores', () => {
  it('ignora las teclas sin acción', () => {
    for (const name of ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'a']) {
      expect(keyAction(key(name), closed)).toBeNull();
      expect(keyAction(key(name), open)).toBeNull();
    }
  });

  it('ignora cualquier combinación con Alt, Ctrl o Meta', () => {
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey'] as const) {
      for (const name of ['ArrowRight', 'ArrowLeft', 'Escape']) {
        expect(keyAction(key(name, { [modifier]: true }), closed)).toBeNull();
        expect(keyAction(key(name, { [modifier]: true }), open)).toBeNull();
        expect(keyAction(key(name, { [modifier]: true }), overview)).toBeNull();
      }
    }
  });
});

describe('keyAction en la portada', () => {
  const intro = { isGalleryOpen: false, isOverview: true, isIntro: true };

  it('las flechas siguen siendo siguiente y anterior (el store decide qué hacen)', () => {
    expect(keyAction(key('ArrowRight'), intro)).toBe('next');
    expect(keyAction(key('ArrowLeft'), intro)).toBe('prev');
  });

  it('Escape no sale de la portada', () => {
    expect(keyAction(key('Escape'), intro)).toBeNull();
  });
});

describe('con la búsqueda abierta', () => {
  it('las teclas son del campo y del diálogo', () => {
    const open = { isGalleryOpen: false, isOverview: true, isSearchOpen: true };
    for (const key of ['ArrowLeft', 'ArrowRight', 'Escape']) {
      expect(keyAction({ key, altKey: false, ctrlKey: false, metaKey: false }, open)).toBeNull();
    }
  });
});

describe('panelScroll', () => {
  const press = (key: string, ctrlKey = false) => panelScroll({ key, ctrlKey, altKey: false, metaKey: false }, 600);

  it('arriba y abajo avanzan una línea; Re y AvPág, casi una pantalla', () => {
    expect(press('ArrowDown')).toBe(40);
    expect(press('ArrowUp')).toBe(-40);
    expect(press('PageDown')).toBe(510);
    expect(press('PageUp')).toBe(-510);
  });

  it('no toca las demás teclas ni los atajos del navegador', () => {
    expect(press('ArrowRight')).toBeNull();
    expect(press('ArrowDown', true)).toBeNull();
  });
});
