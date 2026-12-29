import { describe, expect, it } from 'vitest';
import { cameraMove, isFramed, keptAnchor, neighbourZoom, zoomEdges, NEIGHBOUR_MAX_ZOOM, NEIGHBOUR_MIN_ZOOM, type CameraContext, type Framing } from '@/lib/camera';
import type { Padding } from '@/lib/layout';

const PADDING: Padding = { top: 130, right: 496, bottom: 132, left: 24 };
const SHEET_OPEN: Padding = { top: 54, right: 12, bottom: 560, left: 12 };
const FOCUS_ZOOM = 7.35;

function framing(stopIndex: number, overrides: Partial<Framing> = {}): Framing {
  return { stopIndex, isOverview: false, padding: PADDING, request: 0, ...overrides };
}

function context(overrides: Partial<CameraContext>): CameraContext {
  return {
    previous: framing(0),
    next: framing(1),
    stopCoords: [-21.9, 64.1],
    focusZoom: FOCUS_ZOOM,
    isMoving: false,
    flight: null,
    zoom: 9,
    ...overrides,
  };
}

describe('keptAnchor', () => {
  const previous = { size: { width: 390, height: 740 }, padding: { top: 116, right: 12, bottom: 436, left: 12 } };

  it('si solo cambian las placas, el punto del nuevo centro: nada se mueve', () => {
    expect(keptAnchor(previous, { size: previous.size, padding: { ...previous.padding, bottom: 160 } })).toEqual([195, 348]);
  });

  it('si cambia la ventana, lo que estaba en el centro del hueco, donde lo ha dejado MapLibre', () => {
    const next = { size: { width: 390, height: 680 }, padding: { ...previous.padding, bottom: 376 } };
    expect(keptAnchor(previous, next)).toEqual([195, 180]);
  });
});

describe('cameraMove', () => {
  it('si la persona ha movido el mapa y solo cambia el panel, su vista se queda', () => {
    const next = framing(0, { padding: SHEET_OPEN });
    expect(cameraMove(context({ next, keepView: true, frameZoom: 8 }))).toEqual({ type: 'keep' });
    const overview = { previous: framing(0, { isOverview: true }), next: framing(0, { isOverview: true, padding: SHEET_OPEN }) };
    expect(cameraMove(context({ ...overview, keepView: true }))).toEqual({ type: 'keep' });
    // Con otra parada, se encuadra como siempre.
    expect(cameraMove(context({ keepView: true }))).toMatchObject({ type: 'fly' });
  });

  it('no se mueve si no cambia nada', () => {
    expect(cameraMove(context({ next: framing(0) }))).toEqual({ type: 'none' });
  });

  it('al pedir que se vuelva a encuadrar, vuela a la parada o encuadra el viaje', () => {
    expect(cameraMove(context({ next: framing(0, { request: 1 }), frameZoom: 8 }))).toEqual({
      type: 'fly',
      center: [-21.9, 64.1],
      zoom: 8,
    });
    const overview = { previous: framing(0, { isOverview: true }), next: framing(0, { isOverview: true, request: 1 }) };
    expect(cameraMove(context(overview))).toEqual({ type: 'fit', animate: true });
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

describe('cameraMove en móvil (con encuadre de vecinas)', () => {
  it('manda el zoom del encuadre sobre el que tenga el mapa', () => {
    expect(cameraMove(context({ frameZoom: 10 }))).toMatchObject({ type: 'fly', zoom: 10 });
  });

  it('si solo cambia el hueco libre, reencuadra la parada', () => {
    expect(cameraMove(context({ next: framing(0, { padding: SHEET_OPEN }), frameZoom: 8 }))).toEqual({
      type: 'jump',
      center: [-21.9, 64.1],
      zoom: 8,
    });
  });
});

describe('neighbourZoom', () => {
  const SIZE = { width: 390, height: 788 };
  const at = (...coords: [number, number][]) => coords.map((c) => ({ coords: c }));
  const zoom = (stops: { coords: [number, number] }[], index: number) =>
    neighbourZoom(stops, index, SIZE, { top: 54, right: 12, bottom: 160, left: 12 }, 6);

  it('deja las dos vecinas dentro del hueco, con la parada en el centro', () => {
    const stops = at([-1, 0], [0, 0], [0.5, 0]);
    // Medio hueco: (390 - 24) / 2 - 32 = 151 px para 1° de longitud.
    expect(zoom(stops, 1)).toBeCloseTo(Math.log2(151 / (512 / 360)), 3);
    // En un extremo solo cuenta la que hay.
    expect(zoom(stops, 2)).toBeGreaterThan(zoom(stops, 1));
  });

  it('tiene topes para paradas pegadas o a miles de kilómetros', () => {
    expect(zoom(at([0, 0], [0, 0]), 0)).toBe(NEIGHBOUR_MAX_ZOOM);
    expect(zoom(at([-120, 40], [140, -35]), 0)).toBe(NEIGHBOUR_MIN_ZOOM);
  });

  it('en apaisado, con casi nada de hueco, no se aleja hasta medio continente', () => {
    const landscape = (stops: { coords: [number, number] }[]) =>
      neighbourZoom(stops, 0, { width: 667, height: 375 }, { top: 128, right: 12, bottom: 160, left: 12 }, 6);
    // Medio hueco mínimo: 48 px para 1° en vertical.
    expect(landscape(at([0, 0], [0, 1]))).toBeCloseTo(Math.log2(48 / (512 / 360)), 2);
  });

  it('cruza el antimeridiano por el lado corto', () => {
    expect(zoom(at([179.5, 0], [-179.5, 0]), 0)).toBeCloseTo(zoom(at([0, 0], [1, 0]), 0), 6);
  });

  it('con una sola parada no hay vecinas', () => {
    expect(zoom(at([0, 0]), 0)).toBe(6);
  });
});

describe('zoomEdges', () => {
  it('avisa en cada tope', () => {
    expect(zoomEdges(5, 0, 22, 900)).toEqual({ atMin: false, atMax: false });
    expect(zoomEdges(22, 0, 22, 900)).toEqual({ atMin: false, atMax: true });
  });

  it('por abajo manda el alto de la ventana: el mundo no puede ser más bajo', () => {
    expect(zoomEdges(Math.log2(900 / 512), 0, 22, 900).atMin).toBe(true);
    expect(zoomEdges(0, 0, 22, 400).atMin).toBe(true);
  });
});

describe('isFramed', () => {
  const size = { width: 390, height: 844 };
  const padding = { top: 116, right: 12, bottom: 160, left: 12 };
  // El centro del hueco: (195, 400).

  it('da por encuadrado lo que se ha desviado poco', () => {
    expect(isFramed({ x: 215, y: 420 }, size, padding, 9.2, 9)).toBe(true);
  });

  it('deja de estarlo al desplazar o al ampliar', () => {
    expect(isFramed({ x: 195, y: 440 }, size, padding, 9, 9)).toBe(false);
    expect(isFramed({ x: 195, y: 400 }, size, padding, 9.5, 9)).toBe(false);
    expect(isFramed({ x: 195, y: 400 }, size, padding, 8.5, 9)).toBe(false);
  });
});
