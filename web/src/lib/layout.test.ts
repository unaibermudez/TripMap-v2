import { describe, expect, it } from 'vitest';
import {
  cameraPadding,
  endSheetHeight,
  focusZoom,
  growPadding,
  hasHalfSheet,
  isCompactRow,
  isGalleryWide,
  isSheetCovering,
  isMobileWidth,
  layoutCssVars,
  overviewFitPadding,
  panelPhotoHeight,
  cardPhotoHeight,
  cardsHeight,
  CARDS_HEIGHT,
  panelWidth,
  OVERVIEW_MAX_ZOOM,
  paddingDelta,
  samePadding,
  sheetHalfHeight,
  sheetFullHeight,
  snapSheet,
  closedSheetHeight,
  TRIP_PEEK_HEIGHT,
  tripCompactHeight,
} from '@/lib/layout';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

describe('isMobileWidth', () => {
  it('corta en el md de Tailwind', () => {
    expect(isMobileWidth(767)).toBe(true);
    expect(isMobileWidth(768)).toBe(false);
  });
});

describe('el panel de escritorio', () => {
  it('mide 408 px, y 360 por debajo de 1140', () => {
    expect(panelWidth(1139)).toBe(360);
    expect(panelWidth(1140)).toBe(408);
    expect(panelWidth(1920)).toBe(408);
  });

  it('una apaisada va a todo el ancho en una caja de 4:3', () => {
    const landscape = { width: 1600, height: 900 };
    expect(panelPhotoHeight({ width: 1440, height: 900 }, landscape)).toBe(306);
    expect(panelPhotoHeight({ width: 1024, height: 900 }, landscape)).toBe(270);
  });

  it('una vertical o una ventana baja no dejan sin sitio al nombre', () => {
    const portrait = { width: 1200, height: 1600 };
    expect(panelPhotoHeight({ width: 1440, height: 900 }, portrait)).toBe(470);
    expect(panelPhotoHeight({ width: 1280, height: 560 }, portrait)).toBe(160);
  });
});

describe('la tarjeta al llegar', () => {
  const landscape = { width: 1600, height: 1200 };
  const portrait = { width: 1200, height: 1600 };

  it('crece con la foto, más si es vertical', () => {
    expect(cardPhotoHeight(landscape, 844)).toBe(250);
    expect(cardPhotoHeight(portrait, 844)).toBe(420);
    expect(cardsHeight(250)).toBe(416);
  });

  it('cede alto en una ventana baja y sin foto, o apaisado, no crece', () => {
    expect(cardPhotoHeight(portrait, 727)).toBe(321);
    expect(cardPhotoHeight(landscape, 390)).toBe(0);
    expect(cardPhotoHeight(undefined, 844)).toBe(0);
    expect(cardsHeight(0)).toBe(CARDS_HEIGHT);
  });

  it('la cámara y la atribución dejan sitio a la tarjeta crecida', () => {
    const state = { isOverview: false, isPanelOpen: false, cardPhotoHeight: 250 };
    expect(cameraPadding({ width: 390, height: 844 }, state).bottom).toBe(416 + 45);
    expect(layoutCssVars(state)['--sheet-h']).toBe('416px');
  });
});

describe('alturas de la hoja', () => {
  it('a media altura son 484 px si encima caben el buscador, los días y los botones', () => {
    expect(sheetHalfHeight(844)).toBe(484);
  });

  it('se encoge para que quepan', () => {
    expect(sheetHalfHeight(640)).toBe(336);
  });

  it('completa deja 56 px de mapa', () => {
    expect(sheetFullHeight(844)).toBe(788);
  });

  it('en ventanas bajas no hay media: es la completa', () => {
    for (const height of [375, 553]) {
      expect(hasHalfSheet(height)).toBe(false);
      expect(sheetHalfHeight(height)).toBe(sheetFullHeight(height));
    }
    expect(hasHalfSheet(640)).toBe(true);
  });
});

describe('el nombre de la parada con la tarjeta crecida', () => {
  // Cuánto baja el nombre desde el centro del hueco, y lo que ocupa la atribución sobre la tarjeta.
  const LABEL_BELOW = 42;
  const ATTRIBUTION_TOP = 38;
  it.each([667, 740, 844])('queda por encima de la atribución a 390×%i', (height) => {
    for (const photo of [{ width: 1600, height: 900 }, { width: 900, height: 1600 }]) {
      const cardPhoto = cardPhotoHeight(photo, height);
      const padding = cameraPadding({ width: 390, height }, { isOverview: false, isPanelOpen: false, cardPhotoHeight: cardPhoto });
      const centre = (padding.top + height - padding.bottom) / 2;
      expect(cardPhoto).toBeGreaterThan(0);
      expect(centre + LABEL_BELOW).toBeLessThanOrEqual(height - cardsHeight(cardPhoto) - ATTRIBUTION_TOP);
    }
  });
});

describe('closedSheetHeight', () => {
  it('es la de las tarjetas, sin acercarse a la media altura', () => {
    expect(closedSheetHeight(0, 844)).toBe(160);
    expect(closedSheetHeight(150, 844)).toBe(316);
    expect(closedSheetHeight(420, 844)).toBe(364);
    expect(snapSheet(424, 844, closedSheetHeight(420, 844))).toBe('half');
    expect(snapSheet(423, 844, closedSheetHeight(420, 844))).toBe('closed');
  });
});

describe('snapSheet', () => {
  it('encaja en la altura más cercana: recogida, media o completa', () => {
    expect(snapSheet(0, 844)).toBe('closed');
    expect(snapSheet(321, 844)).toBe('closed');
    expect(snapSheet(323, 844)).toBe('half');
    expect(snapSheet(636, 844)).toBe('half');
    expect(snapSheet(637, 844)).toBe('full');
  });

  it('recogida puede ser la cabecera de la ficha del viaje', () => {
    expect(snapSheet(300, 844, TRIP_PEEK_HEIGHT)).toBe('half');
    expect(snapSheet(280, 844, TRIP_PEEK_HEIGHT)).toBe('closed');
  });

  it('un gesto rápido pasa al siguiente encaje en su sentido aunque no llegue a la mitad', () => {
    expect(snapSheet(534, 844, 160, 1)).toBe('full');
    expect(snapSheet(394, 844, 160, -1)).toBe('closed');
    expect(snapSheet(694, 844, 160, -1)).toBe('half');
    expect(snapSheet(200, 844, 160, 1)).toBe('half');
    expect(snapSheet(100, 844, 160, -1)).toBe('closed');
    expect(snapSheet(534, 844, 160, 0.3)).toBe('half');
  });

  it('sin media altura, el gesto rápido salta de recogida a completa', () => {
    expect(snapSheet(170, 375, 160, 1)).toBe('full');
    expect(snapSheet(300, 375, 160, -1)).toBe('closed');
  });

  it('sin media altura, recogida o completa', () => {
    expect(snapSheet(200, 375)).toBe('closed');
    expect(snapSheet(260, 375)).toBe('full');
    expect(snapSheet(319, 375)).toBe('full');
  });
});

describe('isSheetCovering', () => {
  const stop = { isOverview: false, isPanelOpen: true };
  it('la parada tapa a altura completa, o abierta donde no cabe la media', () => {
    expect(isSheetCovering(stop, 844)).toBe(false);
    expect(isSheetCovering({ ...stop, isSheetFull: true }, 844)).toBe(true);
    expect(isSheetCovering(stop, 375)).toBe(true);
    expect(isSheetCovering({ ...stop, isPanelOpen: false }, 375)).toBe(false);
  });

  it('la ficha del viaje solo tapa desplegada', () => {
    const trip = { isOverview: true, isPanelOpen: false };
    expect(isSheetCovering(trip, 844)).toBe(false);
    expect(isSheetCovering(trip, 375)).toBe(false);
    expect(isSheetCovering({ ...trip, tripSheet: 'full' }, 375)).toBe(true);
  });
});

describe('hoja del viaje compacta', () => {
  it('solo donde no cabe la media, y en una fila si además es apaisado', () => {
    expect(tripCompactHeight({ width: 390, height: 844 })).toBeUndefined();
    expect(tripCompactHeight({ width: 360, height: 560 })).toBe(200);
    expect(tripCompactHeight({ width: 375, height: 553 })).toBe(200);
    expect(tripCompactHeight({ width: 667, height: 375 })).toBe(92);
    // Con un solo botón no queda hueco debajo.
    expect(tripCompactHeight({ width: 360, height: 560 }, false)).toBe(144);
    expect(tripCompactHeight({ width: 667, height: 375 }, false)).toBe(92);
    expect(tripCompactHeight({ width: 360, height: 560 }, true, true)).toBe(212);
    expect(tripCompactHeight({ width: 667, height: 375 }, true, true)).toBe(92);
    expect(isCompactRow({ width: 400, height: 375 })).toBe(false);
  });

  it('la cámara y las variables dejan ese hueco, también desplegada', () => {
    const low = { width: 360, height: 560 };
    for (const tripSheet of ['peek', 'half', 'full'] as const) {
      expect(cameraPadding(low, { isOverview: true, isPanelOpen: false, tripSheet }).bottom).toBe(200);
    }
    const state = { isOverview: true, isPanelOpen: false, compactTrip: 200 };
    expect(layoutCssVars(state)['--sheet-h']).toBe('200px');
    expect(layoutCssVars({ ...state, tripSheet: 'full' })['--sheet-h']).toBe('var(--sheet-full)');
  });
});

describe('cameraPadding', () => {
  it('plegado el panel, libera la izquierda y deja sitio a la tarjeta', () => {
    const padding = cameraPadding({ width: 1440, height: 900 }, { isOverview: false, isPanelOpen: false, isPanelFolded: true });
    expect(padding).toEqual({ top: 68, right: 76, bottom: 184, left: 24 });
  });

  it('escritorio: deja fuera el panel, los días y la barra de controles', () => {
    expect(cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: false })).toEqual({
      top: 68,
      right: 76,
      bottom: 32,
      left: 432,
    });
    expect(cameraPadding({ width: 1024, height: 768 }, { isOverview: true, isPanelOpen: false }).left).toBe(384);
  });

  it('escritorio: la hoja móvil no cuenta', () => {
    expect(cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: true })).toEqual(
      cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: false }),
    );
  });

  it('portada de escritorio: el mismo hueco que la vista general', () => {
    expect(cameraPadding(DESKTOP, { isOverview: true, isPanelOpen: false, isIntro: true })).toEqual(
      cameraPadding(DESKTOP, { isOverview: true, isPanelOpen: false }),
    );
  });

  it('móvil: abajo, la hoja recogida o a media altura', () => {
    expect(cameraPadding(PHONE, { isOverview: false, isPanelOpen: false })).toEqual({
      top: 116,
      right: 12,
      bottom: 160,
      left: 12,
    });
    expect(cameraPadding(PHONE, { isOverview: false, isPanelOpen: true }).bottom).toBe(484);
    // A altura completa no se ve mapa: cuenta como media y la cámara no se mueve.
    expect(cameraPadding(PHONE, { isOverview: false, isPanelOpen: true, isSheetFull: true }).bottom).toBe(484);
    expect(cameraPadding(PHONE, { isOverview: true, isPanelOpen: false }).bottom).toBe(484);
    expect(cameraPadding(PHONE, { isOverview: true, isPanelOpen: false, tripSheet: 'peek' }).bottom).toBe(100);
    // Sin fila de días solo queda el buscador arriba.
    expect(cameraPadding(PHONE, { isOverview: false, isPanelOpen: false, hasDayChips: false }).top).toBe(76);
    // Apaisado no hay media altura: detrás de la completa vale la recogida.
    expect(cameraPadding({ width: 667, height: 375 }, { isOverview: false, isPanelOpen: true }).bottom).toBe(160);
  });

  it('el padding siempre deja hueco de mapa en los tamaños de referencia', () => {
    for (const size of [DESKTOP, PHONE, { width: 1024, height: 768 }]) {
      for (const isOverview of [false, true]) {
        for (const isPanelOpen of [false, true]) {
          const p = cameraPadding(size, { isOverview, isPanelOpen });
          expect(size.width - p.left - p.right).toBeGreaterThan(200);
          expect(size.height - p.top - p.bottom).toBeGreaterThan(200);
        }
      }
    }
  });
});

describe('focusZoom', () => {
  it('se acerca menos en móvil, que ve menos mapa', () => {
    expect(focusZoom(390)).toBeLessThan(focusZoom(1440));
  });
});

describe('encuadre de la vista general', () => {
  it('en escritorio deja el mismo aire por los cuatro lados', () => {
    expect(overviewFitPadding(DESKTOP, { top: 94, right: 388, bottom: 140, left: 24 })).toEqual({
      top: 118,
      right: 412,
      bottom: 164,
      left: 48,
    });
  });

  it('un viaje pequeño llena el hueco', () => {
    expect(OVERVIEW_MAX_ZOOM).toBeGreaterThanOrEqual(10);
    expect(OVERVIEW_MAX_ZOOM).toBeLessThanOrEqual(12);
  });

  it('en móvil deja libre el botón de capas, también en una ventana baja', () => {
    const padding = cameraPadding(PHONE, { isOverview: true, isPanelOpen: false });
    expect(overviewFitPadding(PHONE, padding)).toEqual({ top: 128, right: 72, bottom: 536, left: 24 });
    expect(overviewFitPadding({ width: 667, height: 375 }, padding).right).toBe(72);
  });

  it('en móvil deja bajo el viaje la franja de la atribución y medio marcador', () => {
    const padding = cameraPadding(PHONE, { isOverview: true, isPanelOpen: false });
    // 6 px de hueco y dos líneas de atribución (32), más el radio de un marcador.
    expect(overviewFitPadding(PHONE, padding).bottom - padding.bottom).toBeGreaterThanOrEqual(6 + 32 + 12);
  });

  it('en los móviles de referencia queda sitio para el viaje', () => {
    for (const [width, height] of [[320, 568], [360, 640], [390, 844], [430, 932], [667, 375]] as const) {
      const size = { width, height };
      const p = overviewFitPadding(size, cameraPadding(size, { isOverview: true, isPanelOpen: false }));
      expect(size.width - p.left - p.right).toBeGreaterThan(200);
      expect(size.height - p.top - p.bottom).toBeGreaterThan(100);
    }
  });
});

describe('padding', () => {
  const a = { top: 10, right: 20, bottom: 30, left: 40 };

  it('paddingDelta da lo que falta, también en negativo', () => {
    expect(paddingDelta(a, { top: 5, right: 25, bottom: 30, left: 0 })).toEqual({
      top: 5,
      right: -5,
      bottom: 0,
      left: 40,
    });
  });

  it('paddingDelta toma como 0 los lados que no vienen', () => {
    expect(paddingDelta(a, { left: 40 })).toEqual({ top: 10, right: 20, bottom: 30, left: 0 });
  });

  it('growPadding suma a los cuatro lados', () => {
    expect(growPadding(a, 2)).toEqual({ top: 12, right: 22, bottom: 32, left: 42 });
  });

  it('samePadding compara lado a lado', () => {
    expect(samePadding(a, { ...a })).toBe(true);
    expect(samePadding(a, { ...a, left: 41 })).toBe(false);
  });
});

describe('layoutCssVars', () => {
  const STOP = { isOverview: false, isPanelOpen: false };
  const OVERVIEW = { isOverview: true, isPanelOpen: false };

  it('expone las medidas en px', () => {
    const vars = layoutCssVars(STOP);
    expect(vars['--panel-w']).toBe('408px');
    expect(layoutCssVars({ ...STOP, width: 1024 })['--panel-w']).toBe('360px');
    expect(vars['--minimap-w']).toBe('240px');
    expect(vars['--sheet-half']).toBe('min(484px, 100dvh - 304px)');
    expect(vars['--sheet-full']).toBe('calc(100dvh - 56px - var(--safe-b))');
  });

  it('la atribución va abajo, a la derecha del panel', () => {
    const vars = layoutCssVars(STOP);
    expect(vars['--attrib-left']).toBe('416px');
    expect(vars['--attrib-bottom']).toBe('8px');
    expect(vars['--attrib-right']).toBe('72px');
  });

  it('con el panel plegado, la atribución va al borde', () => {
    expect(layoutCssVars({ ...STOP, isPanelFolded: true })['--attrib-left']).toBe('8px');
  });

  it('--sheet-h sigue al panel', () => {
    expect(layoutCssVars(STOP)['--sheet-h']).toBe('160px');
    expect(layoutCssVars({ ...STOP, isPanelOpen: true, isSheetFull: true })['--sheet-h']).toBe('var(--sheet-full)');
    expect(layoutCssVars({ ...STOP, isPanelOpen: true })['--sheet-h']).toBe('var(--sheet-half)');
  });

  it('en la vista general manda la ficha del viaje', () => {
    expect(layoutCssVars(OVERVIEW)['--sheet-h']).toBe('var(--sheet-half)');
    expect(layoutCssVars({ ...OVERVIEW, tripSheet: 'peek' })['--sheet-h']).toBe('100px');
    expect(layoutCssVars({ ...OVERVIEW, tripSheet: 'full' })['--sheet-h']).toBe('var(--sheet-full)');
  });

  it('--sheet-h sigue al dedo mientras se arrastra', () => {
    expect(layoutCssVars(STOP, 312)['--sheet-h']).toBe('312px');
    expect(layoutCssVars({ ...STOP, isPanelOpen: true }, 300)['--sheet-h']).toBe('300px');
  });

  it('en la vista general las placas son algo más opacas', () => {
    expect(layoutCssVars(STOP)['--plate-alpha']).toBe('0.9');
    expect(layoutCssVars(OVERVIEW)['--plate-alpha']).toBe('0.92');
  });
});

describe('isGalleryWide', () => {
  it('pide 768 de ancho y 600 de alto, como la variante gallery-wide', () => {
    expect(isGalleryWide(1440, 900)).toBe(true);
    expect(isGalleryWide(768, 600)).toBe(true);
    expect(isGalleryWide(767, 900)).toBe(false);
    // Un móvil apaisado tiene el ancho, pero no el alto.
    expect(isGalleryWide(844, 390)).toBe(false);
    expect(isGalleryWide(390, 844)).toBe(false);
  });
});

describe('endSheetHeight', () => {
  it('crece con la foto, mengua sin salidas y deja ver el mapa', () => {
    expect(endSheetHeight(844, { hasPhoto: true, exits: 2 })).toBe(490);
    expect(endSheetHeight(844, { hasPhoto: false, exits: 2 })).toBe(262);
    expect(endSheetHeight(844, { hasPhoto: false, exits: 0 })).toBe(150);
    expect(endSheetHeight(500, { hasPhoto: true, exits: 2 })).toBeLessThan(400);
  });
});

describe('el botón de la última parada', () => {
  it('suma su sitio a lo que ocupan las tarjetas', () => {
    const state = { isOverview: false, isPanelOpen: false, tripSheet: 'half' as const, width: 390 };
    expect(layoutCssVars(state, null)['--sheet-h']).toBe('160px');
    expect(layoutCssVars({ ...state, finishButton: true }, null)['--sheet-h']).toBe('220px');
  });

  it('la cámara reserva además el de la atribución, aunque la parada no tenga foto', () => {
    const state = { isOverview: false, isPanelOpen: false, tripSheet: 'half' as const };
    const size = { width: 390, height: 844 };
    // 160 de las tarjetas; con el botón, 60 más y 45 de la atribución.
    expect(cameraPadding(size, state).bottom).toBe(160);
    expect(cameraPadding(size, { ...state, finishButton: true }).bottom).toBe(265);
  });
});
