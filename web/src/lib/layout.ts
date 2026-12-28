/**
 * Medidas del armazón «Basalto», en píxeles CSS. Son la única fuente: la
 * interfaz las lee como variables CSS (`layoutCssVars`) y la cámara del mapa las
 * usa para no dejar la parada debajo de una placa (`cameraPadding`).
 */

/** Por debajo de este ancho la interfaz es la de móvil (el `md` de Tailwind). */
const MOBILE_MAX_WIDTH = 768;

/**
 * Desde este ancho la barra de controles cabe en la fila del título, entre su
 * placa y la tarjeta (24 + 175 + 24 + 413 + 496 ≈ 1132). Por debajo, y hasta
 * móvil, va debajo del título y solo con iconos.
 */
const WIDE_MIN_WIDTH = 1140;

/** Escritorio: separación de las placas con el borde y entre ellas. */
/** Alto del header compartido (`SiteHeader`): el visor ocupa la ventana menos esta barra. */
export const SITE_HEADER_HEIGHT = 56;

/** Alto del visor en la ventana actual. */
export const viewerHeight = (): number => window.innerHeight - SITE_HEADER_HEIGHT;

const MARGIN = 24;
const CARD_WIDTH = 448;
const RAIL_HEIGHT = 92;
/** 44 px de botones más el borde de la placa, que va por dentro de la caja. */
const TOOLBAR_HEIGHT = 46;
/** Ancho de la barra con sus textos (desde `wide`), medido en el navegador. */
const TOOLBAR_WIDTH = 284;
/** Placa del título: título de 22 px y fechas, medida en el navegador. */
const TITLE_PLATE_HEIGHT = 70;
/** Hueco entre el título y la barra cuando esta va debajo. */
const TOOLBAR_STACK_GAP = 12;
/**
 * Vista general: la ficha de la parada sustituye a la tarjeta, arriba a la
 * derecha y bajo la barra; la leyenda de capítulos, abajo a la derecha sobre el
 * raíl. Las dos miden lo mismo de ancho.
 */
const CHIP_WIDTH = 340;
/** Hueco entre la barra y la ficha: la deja a 84 px del borde, como el diseño. */
const CHIP_GAP = 14;
/** Hueco entre el raíl y la leyenda. */
const LEGEND_GAP = 20;
/**
 * Opacidad del fondo de las placas y del raíl. En la vista general suben un
 * poco, como en el diseño, que la pinta sobre Positron.
 */
const PLATE_ALPHA = 0.9;
const OVERVIEW_PLATE_ALPHA = 0.92;
const RAIL_ALPHA = 0.92;
const OVERVIEW_RAIL_ALPHA = 0.94;
/** Portada en escritorio: la placa de presentación, arriba a la izquierda. */
const INTRO_WIDTH = 448;
/** Portada en móvil: la presentación ocupa el sitio de la hoja, con esta altura. */
export const MOBILE_INTRO_HEIGHT = 380;
/** Hueco entre la atribución y la placa que tiene debajo. */
const ATTRIBUTION_GAP = 8;

/** Móvil. */
const MOBILE_MARGIN = 12;
const MOBILE_RAIL_HEIGHT = 44;
export const ICON_BUTTON = 44;
/** Placa del título en una línea: título de 22 px y fechas. */
const MOBILE_TITLE_PLATE_HEIGHT = 42;
const MOBILE_ATTRIBUTION_GAP = 6;
const MOBILE_ATTRIBUTION_INSET = 8;
const GRABBER_HEIGHT = 18;
/**
 * Hoja recogida: asa (18) + raíl (44) + cabecera de la parada + navegación
 * (56), como en el diseño de móvil.
 */
export const SHEET_COLLAPSED_HEIGHT = 248;
const SHEET_HALF_MAX_HEIGHT = 560;
/** Lo que se deja de mapa por encima de la hoja a media altura. */
const SHEET_HALF_MAP_ROOM = 200;

/**
 * Zoom de una parada: el de la vista regional del diseño en cada tamaño,
 * medido sobre las distancias entre paradas de las referencias.
 */
const FOCUS_ZOOM_DESKTOP = 7.35;
const FOCUS_ZOOM_MOBILE = 6.2;
/** La vista general nunca se acerca más que esto por debajo del zoom de parada. */
const OVERVIEW_ZOOM_OUT = 1;

export interface Size {
  width: number;
  height: number;
}

interface LayoutState {
  isOverview: boolean;
  isPanelOpen: boolean;
  /** Portada: no hay raíl ni tarjeta, sino la presentación y la leyenda. */
  isIntro?: boolean;
}

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function isMobileWidth(width: number): boolean {
  return width < MOBILE_MAX_WIDTH;
}

/** Alto mínimo de la disposición de escritorio de la galería. */
const GALLERY_WIDE_MIN_HEIGHT = 600;
/** Ancho del minimapa de la galería; el pie y las miniaturas se paran antes. */
const MINIMAP_WIDTH = 240;

/**
 * La variante `gallery-wide` de global.css (768 de ancho y 600 de alto), para
 * lo que no se puede decidir con CSS: el minimapa, que fuera de ella no debe ni
 * crear su contexto WebGL.
 */
export function isGalleryWide(width: number, height: number): boolean {
  return !isMobileWidth(width) && height >= GALLERY_WIDE_MIN_HEIGHT;
}

/** Escritorio con la barra en la fila del título. */
export function isWideWidth(width: number): boolean {
  return width >= WIDE_MIN_WIDTH;
}

/** El borde superior del hueco de mapa en escritorio: el título o la barra. */
export function desktopTopInset(width: number): number {
  const title = MARGIN + TITLE_PLATE_HEIGHT;
  return isWideWidth(width) ? title : title + TOOLBAR_STACK_GAP + TOOLBAR_HEIGHT;
}

/** La hoja a media altura: 560 px, salvo que no quede el mapa mínimo encima. */
export function sheetHalfHeight(viewportHeight: number): number {
  return Math.max(
    SHEET_COLLAPSED_HEIGHT,
    Math.min(SHEET_HALF_MAX_HEIGHT, viewportHeight - SHEET_HALF_MAP_ROOM),
  );
}

export function sheetHeight(viewportHeight: number, isPanelOpen: boolean): number {
  return isPanelOpen ? sheetHalfHeight(viewportHeight) : SHEET_COLLAPSED_HEIGHT;
}

/**
 * La altura en la que se queda la hoja al soltarla: la más cercana de las dos.
 * Un arrastre corto no la mueve de sitio.
 */
export function snapSheetOpen(height: number, viewportHeight: number): boolean {
  const half = sheetHalfHeight(viewportHeight);
  return height - SHEET_COLLAPSED_HEIGHT > half - height;
}

/**
 * El hueco de mapa que queda libre de placas, como padding de la cámara: así la
 * parada enfocada cae en el centro de lo que se ve, no debajo de la tarjeta.
 */
export function cameraPadding(size: Size, state: LayoutState): Padding {
  if (isMobileWidth(size.width)) {
    // Simétrico a los lados: la columna de iconos está arriba, lejos de donde
    // cae la parada, y así queda centrada como en el diseño.
    return {
      top: MOBILE_MARGIN + MOBILE_TITLE_PLATE_HEIGHT,
      right: MOBILE_MARGIN,
      bottom: state.isIntro === true ? MOBILE_INTRO_HEIGHT : sheetHeight(size.height, state.isPanelOpen),
      left: MOBILE_MARGIN,
    };
  }

  // En la portada la presentación tapa la izquierda y la leyenda la derecha;
  // no hay raíl abajo ni título aparte arriba.
  if (state.isIntro === true) {
    return {
      top: MARGIN,
      right: CHIP_WIDTH + 2 * MARGIN,
      bottom: MARGIN,
      left: INTRO_WIDTH + 2 * MARGIN,
    };
  }

  // En la vista general solo tapa la ficha (y la leyenda, que mide lo mismo).
  const side = state.isOverview ? CHIP_WIDTH : CARD_WIDTH;
  return {
    top: desktopTopInset(size.width),
    right: side + 2 * MARGIN,
    bottom: RAIL_HEIGHT + 2 * MARGIN,
    left: MARGIN,
  };
}

export function focusZoom(width: number): number {
  return isMobileWidth(width) ? FOCUS_ZOOM_MOBILE : FOCUS_ZOOM_DESKTOP;
}

/** Aire extra alrededor del viaje entero en la vista general. */
export function overviewMargin(width: number): number {
  return isMobileWidth(width) ? MOBILE_MARGIN : MARGIN;
}

/** Lo más cerca que llega la vista general: siempre más lejos que una parada. */
export function overviewMaxZoom(width: number): number {
  return focusZoom(width) - OVERVIEW_ZOOM_OUT;
}

/**
 * `fitBounds` de MapLibre suma su `padding` al que ya tiene la cámara. Para
 * encuadrar con `target` sin tocar el de la cámara (y sin el salto que daría
 * cambiarlo antes de volar) se le pasa la diferencia, que puede ser negativa.
 * MapLibre tipa su padding con lados opcionales: el que falta es 0.
 */
export function paddingDelta(target: Padding, current: Partial<Padding>): Padding {
  return {
    top: target.top - (current.top ?? 0),
    right: target.right - (current.right ?? 0),
    bottom: target.bottom - (current.bottom ?? 0),
    left: target.left - (current.left ?? 0),
  };
}

export function growPadding(padding: Padding, by: number): Padding {
  return {
    top: padding.top + by,
    right: padding.right + by,
    bottom: padding.bottom + by,
    left: padding.left + by,
  };
}

export function samePadding(a: Padding, b: Padding): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

const px = (value: number): string => `${value}px`;

/**
 * Las medidas como variables CSS, para la raíz del visor. `--sheet-h` es la
 * altura de la hoja: la del dedo mientras se arrastra y, si no, la encajada. De
 * ella cuelgan la hoja y la atribución en móvil.
 *
 * En la vista general no hay tarjeta: el raíl y la barra llegan hasta el margen
 * derecho, y la atribución se para antes de la leyenda.
 */
export function layoutCssVars(
  state: LayoutState,
  dragHeight: number | null = null,
): Record<string, string> {
  // Lo mismo que `sheetHalfHeight`: el visor mide `100dvh` menos el header, igual que el mapa.
  const half =
    `max(${px(SHEET_COLLAPSED_HEIGHT)}, ` +
    `min(${px(SHEET_HALF_MAX_HEIGHT)}, 100dvh - ${px(SITE_HEADER_HEIGHT)} - ${px(SHEET_HALF_MAP_ROOM)}))`;
  const cardGutter = CARD_WIDTH + 2 * MARGIN;

  return {
    '--margin': px(MARGIN),
    '--card-w': px(CARD_WIDTH),
    '--plates-right': px(state.isOverview ? MARGIN : cardGutter),
    '--rail-h': px(RAIL_HEIGHT),
    '--toolbar-h': px(TOOLBAR_HEIGHT),
    '--toolbar-w': px(TOOLBAR_WIDTH),
    '--title-plate-h': px(TITLE_PLATE_HEIGHT),
    '--toolbar-stack-gap': px(TOOLBAR_STACK_GAP),
    '--chip-w': px(CHIP_WIDTH),
    '--chip-top': px(MARGIN + TOOLBAR_HEIGHT + CHIP_GAP),
    '--legend-bottom': px(state.isIntro === true ? MARGIN : MARGIN + RAIL_HEIGHT + LEGEND_GAP),
    '--intro-w': px(INTRO_WIDTH),
    '--minimap-w': px(MINIMAP_WIDTH),
    '--plate-alpha': String(state.isOverview ? OVERVIEW_PLATE_ALPHA : PLATE_ALPHA),
    '--rail-alpha': String(state.isOverview ? OVERVIEW_RAIL_ALPHA : RAIL_ALPHA),
    '--attrib-bottom': px(state.isIntro === true ? MARGIN : MARGIN + RAIL_HEIGHT + ATTRIBUTION_GAP),
    '--attrib-right': px(state.isOverview ? CHIP_WIDTH + 2 * MARGIN : cardGutter),
    '--m-margin': px(MOBILE_MARGIN),
    '--m-rail-h': px(MOBILE_RAIL_HEIGHT),
    '--icon-btn': px(ICON_BUTTON),
    '--grabber-h': px(GRABBER_HEIGHT),
    '--m-attrib-inset': px(MOBILE_ATTRIBUTION_INSET),
    '--m-attrib-gap': px(MOBILE_ATTRIBUTION_GAP),
    '--sheet-collapsed': px(SHEET_COLLAPSED_HEIGHT),
    '--sheet-half': half,
    '--sheet-h':
      state.isIntro === true
        ? px(MOBILE_INTRO_HEIGHT)
        : dragHeight !== null
        ? px(dragHeight)
        : state.isPanelOpen
          ? 'var(--sheet-half)'
          : 'var(--sheet-collapsed)',
  };
}
