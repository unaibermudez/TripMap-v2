import { describe, expect, it } from 'vitest';
import { dragOwner, nearestSlide, releaseVelocity } from '@/lib/sheetDrag';

describe('dragOwner', () => {
  const gesture = { dx: 0, dy: -20, canExpand: true, scrollTop: 0 };

  it('hacia arriba es de la hoja solo si puede crecer', () => {
    expect(dragOwner(gesture)).toBe('sheet');
    expect(dragOwner({ ...gesture, scrollTop: 40 })).toBe('sheet');
    expect(dragOwner({ ...gesture, canExpand: false })).toBe('native');
  });

  it('hacia abajo es de la hoja solo con el scroll arriba del todo', () => {
    expect(dragOwner({ ...gesture, dy: 20 })).toBe('sheet');
    expect(dragOwner({ ...gesture, dy: 20, canExpand: false })).toBe('sheet');
    expect(dragOwner({ ...gesture, dy: 20, scrollTop: 1 })).toBe('native');
  });

  it('espera a tener recorrido y decide por el sentido que domina', () => {
    expect(dragOwner({ ...gesture, dx: 3, dy: 2 })).toBe('wait');
    expect(dragOwner({ ...gesture, dx: -5, dy: -5 })).toBe('wait');
    expect(dragOwner({ ...gesture, dx: 4, dy: -20 })).toBe('sheet');
  });

  it('lo horizontal nunca es de la hoja', () => {
    expect(dragOwner({ ...gesture, dx: 30 })).toBe('native');
    expect(dragOwner({ ...gesture, dx: -20 })).toBe('native');
  });
});

describe('releaseVelocity', () => {
  const at = (y: number, time: number) => ({ x: 0, y, time });

  it('es positiva hacia arriba', () => {
    expect(releaseVelocity([at(500, 0), at(450, 40)], at(400, 80), 500)).toBeCloseTo(1.25);
  });

  it('es cero con un recorrido mínimo o si el dedo se para antes de soltar', () => {
    expect(releaseVelocity([at(500, 0)], at(480, 10), 500)).toBe(0);
    expect(releaseVelocity([at(500, 0), at(300, 40)], at(300, 300), 500)).toBe(0);
  });
});

describe('nearestSlide', () => {
  it('es la foto cuyo sitio queda más cerca', () => {
    expect(nearestSlide(0, [0, 300, 570])).toBe(0);
    expect(nearestSlide(160, [0, 300, 570])).toBe(1);
    expect(nearestSlide(570, [0, 300, 570])).toBe(2);
  });
});
