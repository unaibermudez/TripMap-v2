import { describe, expect, it } from 'vitest';
import {
  cameraPadding,
  desktopTopInset,
  focusZoom,
  growPadding,
  isGalleryWide,
  isMobileWidth,
  isWideWidth,
  layoutCssVars,
  overviewMaxZoom,
  paddingDelta,
  samePadding,
  sheetHalfHeight,
  sheetHeight,
  snapSheetOpen,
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

describe('sheetHalfHeight', () => {
  it('son 560 px si caben con 200 px de mapa encima', () => {
    expect(sheetHalfHeight(844)).toBe(560);
    expect(sheetHalfHeight(760)).toBe(560);
  });

  it('se encoge en pantallas bajas para dejar 200 px de mapa', () => {
    expect(sheetHalfHeight(667)).toBe(467);
  });

  it('nunca baja de la hoja recogida', () => {
    expect(sheetHalfHeight(300)).toBe(248);
  });
});

describe('sheetHeight', () => {
  it('recogida o a media altura según el panel', () => {
    expect(sheetHeight(844, false)).toBe(248);
    expect(sheetHeight(844, true)).toBe(560);
  });
});

describe('snapSheetOpen', () => {
  it('encaja en la altura más cercana', () => {
    expect(snapSheetOpen(250, 844)).toBe(false);
    expect(snapSheetOpen(400, 844)).toBe(false);
    expect(snapSheetOpen(410, 844)).toBe(true);
    expect(snapSheetOpen(560, 844)).toBe(true);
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
      top: 54,
      right: 12,
      bottom: 248,
      left: 12,
    });
    expect(cameraPadding(PHONE, { isOverview: false, isPanelOpen: true }).bottom).toBe(560);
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

describe('overviewMaxZoom', () => {
  it('la vista general nunca se acerca más que una parada', () => {
    for (const width of [390, 1024, 1440]) {
      expect(overviewMaxZoom(width)).toBeLessThan(focusZoom(width));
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
    expect(vars['--sheet-collapsed']).toBe('248px');
    expect(vars['--sheet-half']).toBe('max(248px, min(560px, 100dvh - 56px - 200px))');
  });

  it('--sheet-h sigue al panel', () => {
    expect(layoutCssVars(STOP)['--sheet-h']).toBe('var(--sheet-collapsed)');
    expect(layoutCssVars({ ...STOP, isPanelOpen: true })['--sheet-h']).toBe('var(--sheet-half)');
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

  it('la hoja de móvil no depende de la vista general', () => {
    expect(layoutCssVars(OVERVIEW)['--sheet-h']).toBe('var(--sheet-collapsed)');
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
