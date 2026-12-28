import { describe, expect, it } from 'vitest';
import {
  clampZoom,
  doubleTapZoom,
  dragMode,
  fitSize,
  isDoubleTap,
  MAX_SCALE,
  NO_ZOOM,
  pageStep,
  pinchOf,
  pinchZoom,
  settle,
  shouldDismiss,
  velocity,
} from '@/lib/photoGestures';

const view = { width: 400, height: 800 };
const fit = fitSize({ width: 2000, height: 1000 }, view);

describe('encaje y límites', () => {
  it('encaja la foto entera por el lado que aprieta', () => {
    expect(fit).toEqual({ width: 400, height: 200 });
    expect(fitSize({ width: 100, height: 400 }, view)).toEqual({ width: 200, height: 800 });
  });

  it('no separa la foto de los bordes y la centra donde cabe', () => {
    expect(clampZoom({ scale: 2, x: 900, y: 50 }, fit, view)).toEqual({ scale: 2, x: 200, y: 0 });
    expect(clampZoom({ scale: 1, x: -10, y: 10 }, fit, view)).toEqual(NO_ZOOM);
  });
});

describe('pellizco', () => {
  const from = pinchOf({ x: 50, y: 0 }, { x: 150, y: 0 });

  it('amplía dejando bajo los dedos lo que había', () => {
    expect(pinchZoom(NO_ZOOM, from, pinchOf({ x: 0, y: 0 }, { x: 200, y: 0 }))).toEqual({ scale: 2, x: -100, y: 0 });
  });

  it('pasa poco de los topes y al soltar vuelve a ellos', () => {
    const wide = pinchZoom(NO_ZOOM, from, pinchOf({ x: -500, y: 0 }, { x: 700, y: 0 }));
    expect(wide.scale).toBe(MAX_SCALE + 0.5);
    expect(settle(wide, fit, view).scale).toBe(MAX_SCALE);
    const narrow = pinchZoom(NO_ZOOM, from, pinchOf({ x: 99, y: 0 }, { x: 101, y: 0 }));
    expect(narrow.scale).toBe(0.8);
    expect(settle(narrow, fit, view)).toEqual(NO_ZOOM);
  });

  it('dos dedos en el mismo punto no dividen por cero', () => {
    expect(pinchOf({ x: 1, y: 1 }, { x: 1, y: 1 }).distance).toBe(1);
  });
});

describe('doble toque', () => {
  it('llena la pantalla en el punto tocado, con el tope de 4x', () => {
    const zoom = doubleTapZoom(NO_ZOOM, { x: 100, y: 0 }, fit, view);
    expect(zoom).toEqual({ scale: 4, x: -300, y: 0 });
  });

  it('amplía 2x como poco y, ampliada, vuelve a encajar', () => {
    expect(doubleTapZoom(NO_ZOOM, { x: 0, y: 0 }, view, view).scale).toBe(2);
    expect(doubleTapZoom({ scale: 2, x: 5, y: 5 }, { x: 0, y: 0 }, fit, view)).toEqual(NO_ZOOM);
  });

  it('solo cuenta si va seguido y cerca', () => {
    const first = { x: 0, y: 0, time: 0 };
    expect(isDoubleTap(first, { x: 10, y: 10, time: 200 })).toBe(true);
    expect(isDoubleTap(first, { x: 10, y: 10, time: 400 })).toBe(false);
    expect(isDoubleTap(first, { x: 90, y: 0, time: 100 })).toBe(false);
    expect(isDoubleTap(null, first)).toBe(false);
  });
});

describe('arrastres', () => {
  it('distingue pasar, cerrar y desplazar, y un toque tembloroso', () => {
    expect(dragMode(3, 3, false)).toBeNull();
    expect(dragMode(-20, 5, false)).toBe('page');
    expect(dragMode(5, 20, false)).toBe('dismiss');
    expect(dragMode(5, -20, false)).toBe('none');
    expect(dragMode(20, 0, true)).toBe('pan');
  });

  it('mide la velocidad del último tramo', () => {
    const samples = [
      { x: 0, y: 0, time: 0 },
      { x: 10, y: 0, time: 200 },
      { x: 60, y: 0, time: 250 },
    ];
    expect(velocity(samples, { x: 60, y: 0, time: 260 }).x).toBeCloseTo(50 / 60);
    expect(velocity(samples, { x: 60, y: 0, time: 600 })).toEqual({ x: 0, y: 0 });
  });

  it('pasa de foto por distancia o por velocidad en el mismo sentido', () => {
    expect(pageStep(-130, 0, 390)).toBe(1);
    expect(pageStep(130, 0, 390)).toBe(-1);
    expect(pageStep(-40, -0.5, 390)).toBe(1);
    expect(pageStep(-40, 0.5, 390)).toBe(0);
    expect(pageStep(-40, 0, 390)).toBe(0);
  });

  it('cierra por distancia o con un tirón', () => {
    expect(shouldDismiss(121, 0)).toBe(true);
    expect(shouldDismiss(40, 0.6)).toBe(true);
    expect(shouldDismiss(20, 2)).toBe(false);
    expect(shouldDismiss(100, 0.1)).toBe(false);
  });
});
