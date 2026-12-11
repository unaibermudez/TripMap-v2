import { describe, expect, it } from 'vitest';
import { cameraMove, type CameraContext, type Framing } from '@/lib/camera';
import type { Padding } from '@/lib/layout';

const PADDING: Padding = { top: 130, right: 496, bottom: 132, left: 24 };
const SHEET_OPEN: Padding = { top: 54, right: 12, bottom: 560, left: 12 };
const FOCUS_ZOOM = 7.35;

function framing(stopIndex: number, overrides: Partial<Framing> = {}): Framing {
  return { stopIndex, isOverview: false, padding: PADDING, ...overrides };
}

function context(overrides: Partial<CameraContext>): CameraContext {
  return {
    previous: framing(0),
    next: framing(1),
    stopCoords: [-21.9, 64.1],
    focusZoom: FOCUS_ZOOM,
    isScrubbing: false,
    isMoving: false,
    flight: null,
    zoom: 9,
    ...overrides,
  };
}

describe('cameraMove', () => {
  it('no se mueve si no cambia nada', () => {
    expect(cameraMove(context({ next: framing(0) }))).toEqual({ type: 'none' });
  });

  it('el primer encuadre salta a la parada con el zoom de parada', () => {
    expect(cameraMove(context({ previous: null, next: framing(0) }))).toEqual({
      type: 'jump',
      center: [-21.9, 64.1],
      zoom: FOCUS_ZOOM,
    });
  });

  it('el primer encuadre en la vista general encuadra el viaje sin animar', () => {
    const move = cameraMove(context({ previous: null, next: framing(0, { isOverview: true }) }));
    expect(move).toEqual({ type: 'fit', animate: false });
  });

  it('entre paradas vuela y respeta el zoom que haya', () => {
    expect(cameraMove(context({ zoom: 9 }))).toEqual({
      type: 'fly',
      center: [-21.9, 64.1],
      zoom: 9,
    });
  });

  it('interrumpir un vuelo conserva el zoom de su destino, no el intermedio', () => {
    const move = cameraMove(
      context({
        previous: framing(1),
        next: framing(2),
        isMoving: true,
        flight: { center: [-20, 64], zoom: FOCUS_ZOOM },
        zoom: 6.69,
      }),
    );
    expect(move).toEqual({ type: 'fly', center: [-21.9, 64.1], zoom: FOCUS_ZOOM });
  });

  it('mientras se arrastra el cursor salta en vez de volar', () => {
    expect(cameraMove(context({ isScrubbing: true, zoom: 8 }))).toEqual({
      type: 'jump',
      center: [-21.9, 64.1],
      zoom: 8,
    });
  });

  it('al entrar en la vista general encuadra el viaje animando', () => {
    const move = cameraMove(context({ next: framing(0, { isOverview: true }) }));
    expect(move).toEqual({ type: 'fit', animate: true });
  });

  it('al salir de la vista general vuela con el zoom de parada', () => {
    const move = cameraMove(
      context({ previous: framing(0, { isOverview: true }), next: framing(0), zoom: 5 }),
    );
    expect(move).toEqual({ type: 'fly', center: [-21.9, 64.1], zoom: FOCUS_ZOOM });
  });

  it('en la vista general, un cambio de padding reencuadra sin animar si está quieta', () => {
    const move = cameraMove(
      context({
        previous: framing(0, { isOverview: true }),
        next: framing(0, { isOverview: true, padding: SHEET_OPEN }),
      }),
    );
    expect(move).toEqual({ type: 'fit', animate: false });
  });

  it('en la vista general, un cambio de padding a mitad de movimiento anima', () => {
    const move = cameraMove(
      context({
        previous: framing(0, { isOverview: true }),
        next: framing(0, { isOverview: true, padding: SHEET_OPEN }),
        isMoving: true,
      }),
    );
    expect(move).toEqual({ type: 'fit', animate: true });
  });

  it('si solo cambia el padding con la cámara quieta, lo cambia en el sitio', () => {
    const move = cameraMove(context({ next: framing(0, { padding: SHEET_OPEN }) }));
    expect(move).toEqual({ type: 'repad' });
  });

  it('si solo cambia el padding a mitad de un vuelo, lo retoma hacia el mismo destino', () => {
    const move = cameraMove(
      context({
        next: framing(0, { padding: SHEET_OPEN }),
        isMoving: true,
        flight: { center: [-20, 64], zoom: FOCUS_ZOOM },
        zoom: 6.5,
      }),
    );
    expect(move).toEqual({ type: 'fly', center: [-20, 64], zoom: FOCUS_ZOOM });
  });

  it('si solo cambia el padding mientras el usuario mueve el mapa, no retoma nada', () => {
    const move = cameraMove(
      context({ next: framing(0, { padding: SHEET_OPEN }), isMoving: true, flight: null }),
    );
    expect(move).toEqual({ type: 'repad' });
  });
});
