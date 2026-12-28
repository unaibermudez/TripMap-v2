import { describe, expect, it } from 'vitest';
import {
  cameraPadding,
  desktopTopInset,
  focusZoom,
  growPadding,
  hasHalfSheet,
  isCompactRow,
  isGalleryWide,
  isSheetCovering,
  isMobileWidth,
  isWideWidth,
  layoutCssVars,
  overviewFitPadding,
  OVERVIEW_MAX_ZOOM,
  paddingDelta,
  samePadding,
  sheetHalfHeight,
  sheetFullHeight,
  snapSheet,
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

describe('isWideWidth', () => {
  it('desde 1140 px la barra va en la fila del título', () => {
    expect(isWideWidth(1139)).toBe(false);
    expect(isWideWidth(1140)).toBe(true);
  });
});

describe('desktopTopInset', () => {
  it('en ancho, el título; más estrecho, el título y la barra debajo', () => {
    expect(desktopTopInset(1440)).toBe(94);
    expect(desktopTopInset(1024)).toBe(94 + 12 + 46);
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
    expect(tripCompactHeight({ width: 360, height: 560 })).toBe(152);
    expect(tripCompactHeight({ width: 375, height: 553 })).toBe(152);
    expect(tripCompactHeight({ width: 667, height: 375 })).toBe(92);
    expect(isCompactRow({ width: 400, height: 375 })).toBe(false);
  });

  it('la cámara y las variables dejan ese hueco, también desplegada', () => {
    const low = { width: 360, height: 560 };
    for (const tripSheet of ['peek', 'half', 'full'] as const) {
      expect(cameraPadding(low, { isOverview: true, isPanelOpen: false, tripSheet }).bottom).toBe(152);
    }
    const state = { isOverview: true, isPanelOpen: false, compactTrip: 152 };
    expect(layoutCssVars(state)['--sheet-h']).toBe('152px');
    expect(layoutCssVars({ ...state, tripSheet: 'full' })['--sheet-h']).toBe('var(--sheet-full)');
  });
});

describe('cameraPadding', () => {
  it('escritorio: deja fuera la tarjeta, el raíl y el título', () => {
    expect(cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: false })).toEqual({
      top: 94,
      right: 496,
      bottom: 140,
      left: 24,
    });
  });

  it('escritorio: la hoja móvil no cuenta', () => {
    expect(cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: true })).toEqual(
      cameraPadding(DESKTOP, { isOverview: false, isPanelOpen: false }),
    );
  });

  it('escritorio, vista general: a la derecha solo tapan la ficha y la leyenda', () => {
    expect(cameraPadding(DESKTOP, { isOverview: true, isPanelOpen: false })).toEqual({
      top: 94,
      right: 388,
      bottom: 140,
      left: 24,
    });
  });

  it('escritorio estrecho: arriba deja también la barra', () => {
    expect(cameraPadding({ width: 1024, height: 768 }, { isOverview: false, isPanelOpen: false }).top).toBe(152);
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

  it('portada: entre la presentación y la leyenda o, si es un pasillo, encima de la leyenda', () => {
    const intro = { isOverview: false, isPanelOpen: false, isIntro: true, chapterCount: 6 };
    expect(cameraPadding(DESKTOP, intro)).toEqual({ top: 24, right: 388, bottom: 24, left: 496 });
    expect(cameraPadding({ width: 1024, height: 712 }, intro)).toEqual({ top: 70, right: 24, bottom: 313, left: 496 });
    // A 768 la presentación se estrecha.
    expect(cameraPadding({ width: 768, height: 712 }, intro).left).toBe(404);
  });

  it('el padding siempre deja hueco de mapa en los tamaños de referencia', () => {
    for (const size of [DESKTOP, PHONE, { width: 1024, height: 768 }]) {
      for (const isOverview of [false, true]) {
        for (const isPanelOpen of [false, true]) {
          const p = cameraPadding(size, { isOverview, isPanelOpen });
          if (!isMobileWidth(size.width)) expect(p.top).toBeGreaterThanOrEqual(desktopTopInset(size.width));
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

  it('en móvil deja libres los botones redondos, en columna o en fila', () => {
    const padding = cameraPadding(PHONE, { isOverview: true, isPanelOpen: false });
    expect(overviewFitPadding(PHONE, padding)).toEqual({ top: 128, right: 72, bottom: 524, left: 24 });
    expect(overviewFitPadding({ width: 667, height: 375 }, padding).right).toBe(188);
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
    expect(vars['--card-w']).toBe('448px');
    expect(vars['--rail-h']).toBe('92px');
    expect(vars['--attrib-bottom']).toBe('124px');
    expect(vars['--chip-w']).toBe('340px');
    expect(vars['--minimap-w']).toBe('240px');
    expect(vars['--sheet-half']).toBe('min(484px, 100dvh - 304px)');
    expect(vars['--sheet-full']).toBe('calc(100dvh - 56px - var(--safe-b))');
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

  it('la barra apilada va 12 px bajo el título, de 70 px mientras no se mida', () => {
    expect(layoutCssVars(STOP)['--title-plate-h']).toBe('70px');
    expect(layoutCssVars(STOP)['--toolbar-stack-gap']).toBe('12px');
  });

  it('con la tarjeta, el raíl, la barra y la atribución se paran antes de ella', () => {
    const vars = layoutCssVars(STOP);
    expect(vars['--plates-right']).toBe('496px');
    expect(vars['--attrib-right']).toBe('496px');
  });

  it('en la vista general el raíl y la barra llegan al margen y la atribución deja sitio a la leyenda', () => {
    const vars = layoutCssVars(OVERVIEW);
    expect(vars['--plates-right']).toBe('24px');
    expect(vars['--attrib-right']).toBe('388px');
  });

  it('la ficha va 16 px bajo la barra y la leyenda 20 px sobre el raíl', () => {
    const vars = layoutCssVars(OVERVIEW);
    expect(vars['--chip-top']).toBe('84px');
    expect(vars['--legend-bottom']).toBe('136px');
  });

  it('en la vista general las placas y el raíl son algo más opacos', () => {
    expect(layoutCssVars(STOP)['--plate-alpha']).toBe('0.9');
    expect(layoutCssVars(STOP)['--rail-alpha']).toBe('0.92');
    expect(layoutCssVars(OVERVIEW)['--plate-alpha']).toBe('0.92');
    expect(layoutCssVars(OVERVIEW)['--rail-alpha']).toBe('0.94');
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
