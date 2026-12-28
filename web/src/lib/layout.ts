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

/** Alto del visor en móvil, que no tiene cabecera: la ventana entera. */
export const viewerHeight = (): number => window.innerHeight;

/** Escritorio: separación de las placas con el borde y entre ellas. */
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
/** Alto de la leyenda, medido en el navegador: la cabecera y una fila por capítulo. */
const LEGEND_HEAD_HEIGHT = 49;
const LEGEND_ROW_HEIGHT = 40;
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
/** Hueco entre la atribución y la placa que tiene debajo. */
const ATTRIBUTION_GAP = 8;

/** Móvil. */
const MOBILE_MARGIN = 12;
/** Los botones redondos del mapa. */
export const ICON_BUTTON = 48;
/** El buscador flotante. */
const SEARCH_HEIGHT = 52;
/** Lo que ocupa arriba el buscador, y con él la fila de días (12 + 52 + 8 + 44). */
const MOBILE_TOP = MOBILE_MARGIN + SEARCH_HEIGHT + MOBILE_MARGIN;
const MOBILE_TOP_WITH_DAYS = MOBILE_MARGIN + SEARCH_HEIGHT + 8 + 44;
/** La columna de los tres botones redondos, con sus huecos de 10 px. */
const BUTTON_COLUMN = 3 * ICON_BUTTON + 2 * 10;
const MOBILE_ATTRIBUTION_GAP = 6;
const MOBILE_ATTRIBUTION_INSET = 8;
/** El carrusel de tarjetas: 4 px arriba, la tarjeta (136) y 20 px abajo. */
export const CARDS_HEIGHT = 160;
const SHEET_HALF_MAX_HEIGHT = 484;
/** Por debajo de esto la hoja a media altura no deja sitio a su contenido. */
const SHEET_HALF_MIN_HEIGHT = 280;
/** Por debajo de este alto los botones redondos van en fila (`MapControls`). */
const LOW_HEIGHT = 480;
/** Encima de la hoja a media altura caben el buscador, los días y los botones. */
const SHEET_HALF_MAP_ROOM = MOBILE_TOP_WITH_DAYS + BUTTON_COLUMN + 2 * MOBILE_MARGIN;
/** A altura completa queda una franja de mapa para la atribución. */
const SHEET_FULL_MAP_ROOM = 56;
/** La hoja del viaje recogida: el asa, el título y el resumen. */
export const TRIP_PEEK_HEIGHT = 100;

/**
 * Zoom de una parada: el de la vista regional del diseño en cada tamaño,
 * medido sobre las distancias entre paradas de las referencias.
 */
const FOCUS_ZOOM_DESKTOP = 7.35;
const FOCUS_ZOOM_MOBILE = 6.2;
/**
 * El viaje tiene que llenar el hueco de la vista general, por pequeño que sea: el
 * tope solo frena a un viaje de una parada o de un solo pueblo (unos 20 km de ancho).
 */
export const OVERVIEW_MAX_ZOOM = 11;
/** Aire bajo el viaje en móvil: la atribución y medio marcador. */
const MOBILE_OVERVIEW_BOTTOM = 40;

export interface Size {
  width: number;
  height: number;
}

interface LayoutState {
  isOverview: boolean;
  isPanelOpen: boolean;
  /** La hoja de móvil a altura completa; solo cuenta con `isPanelOpen`. */
  isSheetFull?: boolean;
  /** Portada: no hay raíl ni tarjeta, sino la presentación y la leyenda. */
  isIntro?: boolean;
  /** La hoja del viaje en móvil (portada y vista general). */
  tripSheet?: TripSheetSize;
  /** `tripCompactHeight` de la ventana, para las variables CSS. */
  compactTrip?: number | undefined;
  /** En la portada de escritorio, filas de la leyenda. */
  chapterCount?: number;
  /** En móvil, hay fila de días bajo el buscador. */
  hasDayChips?: boolean;
}

export type TripSheetSize = 'peek' | 'half' | 'full';

/** La hoja del viaje donde no cabe la media altura: asa, título, resumen y acciones. */
const TRIP_COMPACT_HEIGHT = 152;
/** Lo mismo en apaisado, con las acciones al lado del título. */
const TRIP_COMPACT_ROW_HEIGHT = 92;
const COMPACT_ROW_MIN_WIDTH = 560;

/** Si en la hoja compacta las acciones van en la fila del título. */
export function isCompactRow({ width, height }: Size): boolean {
  return height < LOW_HEIGHT && width >= COMPACT_ROW_MIN_WIDTH;
}

/**
 * La altura con la que abre la hoja del viaje en una ventana baja, o `undefined`
 * si cabe la media altura. Sustituye a la recogida y a la media.
 */
export function tripCompactHeight(size: Size): number | undefined {
  if (hasHalfSheet(size.height)) return undefined;
  return isCompactRow(size) ? TRIP_COMPACT_ROW_HEIGHT : TRIP_COMPACT_HEIGHT;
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

/**
 * Si la ventana da para una hoja a media altura. En un móvil apaisado o muy
 * bajo no: la hoja solo está recogida o completa.
 */
export function hasHalfSheet(viewportHeight: number): boolean {
  return viewportHeight - SHEET_HALF_MAP_ROOM >= SHEET_HALF_MIN_HEIGHT;
}

export function sheetFullHeight(viewportHeight: number): number {
  return viewportHeight - SHEET_FULL_MAP_ROOM;
}

/** La hoja a media altura: 484 px o lo que quepa; donde no cabe, es la completa. */
export function sheetHalfHeight(viewportHeight: number): number {
  return hasHalfSheet(viewportHeight)
    ? Math.min(SHEET_HALF_MAX_HEIGHT, viewportHeight - SHEET_HALF_MAP_ROOM)
    : sheetFullHeight(viewportHeight);
}

/** Recogida (las tarjetas o la cabecera de la ficha del viaje), a media altura o completa. */
export type SheetSize = 'closed' | 'half' | 'full';

/**
 * La altura en la que se queda la hoja al soltarla: la más cercana de las tres.
 * Un arrastre corto no la mueve de sitio.
 */
export function snapSheet(height: number, viewportHeight: number, closedHeight = CARDS_HEIGHT): SheetSize {
  const half = sheetHalfHeight(viewportHeight);
  if (height < (closedHeight + half) / 2) return 'closed';
  if (!hasHalfSheet(viewportHeight)) return 'full';
  return height > (half + sheetFullHeight(viewportHeight)) / 2 ? 'full' : 'half';
}

/** Si la hoja que hay abajo lo tapa todo: se esconden el buscador, los días y los botones. */
export function isSheetCovering(state: LayoutState, viewportHeight: number): boolean {
  // La del viaje no se despliega sola: en una ventana baja abre compacta.
  if (state.isOverview) return state.tripSheet === 'full';
  // La de la parada se abre a propósito: donde no cabe la media, es la completa.
  return state.isPanelOpen && (state.isSheetFull === true || !hasHalfSheet(viewportHeight));
}

/**
 * Lo que tapa por abajo en móvil, para la cámara. A altura completa no se ve
 * mapa: cuenta como media (o compacta), y así pasar de una a otra no la mueve.
 */
function mobileBottom(size: Size, state: LayoutState): number {
  if (state.isOverview) {
    return tripCompactHeight(size) ?? (state.tripSheet === 'peek' ? TRIP_PEEK_HEIGHT : sheetHalfHeight(size.height));
  }
  return state.isPanelOpen && hasHalfSheet(size.height) ? sheetHalfHeight(size.height) : CARDS_HEIGHT;
}

/**
 * En la portada la presentación tapa la izquierda y la leyenda, abajo a la
 * derecha; no hay raíl ni título aparte. El viaje va entre las dos o, si ahí
 * queda un pasillo (a 1024, 140 px), encima de la leyenda y bajo la barra.
 */
function introPadding({ width, height }: Size, chapterCount: number): Padding {
  // El mismo ancho que `TripIntro`, que en ventanas estrechas cede ante la leyenda.
  const left = Math.min(INTRO_WIDTH, width - CHIP_WIDTH - 3 * MARGIN) + 2 * MARGIN;
  const between = { top: MARGIN, right: CHIP_WIDTH + 2 * MARGIN, bottom: MARGIN, left };
  const legend = LEGEND_HEAD_HEIGHT + chapterCount * LEGEND_ROW_HEIGHT;
  const above = { top: MARGIN + TOOLBAR_HEIGHT, right: MARGIN, bottom: legend + MARGIN, left };
  const shortSide = ({ top, right, bottom }: Padding) => Math.min(width - left - right, height - top - bottom);
  return shortSide(above) > shortSide(between) ? above : between;
}

/**
 * El hueco de mapa que queda libre de placas, como padding de la cámara: así la
 * parada enfocada cae en el centro de lo que se ve, no debajo de la tarjeta.
 */
export function cameraPadding(size: Size, state: LayoutState): Padding {
  if (isMobileWidth(size.width)) {
    // Simétrico a los lados: los botones del mapa van abajo, en una esquina, y
    // así la parada queda centrada como en el diseño.
    return {
      top: state.hasDayChips === false ? MOBILE_TOP : MOBILE_TOP_WITH_DAYS,
      right: MOBILE_MARGIN,
      bottom: mobileBottom(size, state),
      left: MOBILE_MARGIN,
    };
  }

  if (state.isIntro === true) return introPadding(size, state.chapterCount ?? 0);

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

/**
 * El padding con el que se encuadra el viaje entero: el de la cámara más aire.
 * En móvil, además, se deja libre el lado de los botones redondos, que en una
 * ventana baja van en fila.
 */
export function overviewFitPadding(size: Size, padding: Padding): Padding {
  if (!isMobileWidth(size.width)) return growPadding(padding, MARGIN);
  const buttons = size.height < LOW_HEIGHT ? BUTTON_COLUMN : ICON_BUTTON;
  return {
    top: padding.top + MOBILE_MARGIN,
    right: padding.right + buttons + MOBILE_MARGIN,
    bottom: padding.bottom + MOBILE_OVERVIEW_BOTTOM,
    left: padding.left + MOBILE_MARGIN,
  };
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
 * Las medidas como variables CSS, para la raíz del visor. `--sheet-h` es lo que
 * ocupa en móvil lo que hay abajo (tarjetas, hoja de la parada o ficha del viaje): la
 * altura del dedo mientras se arrastra y, si no, la encajada. De ella cuelgan la
 * hoja, los botones del mapa y la atribución.
 *
 * En la vista general no hay tarjeta: el raíl y la barra llegan hasta el margen
 * derecho, y la atribución se para antes de la leyenda.
 */
export function layoutCssVars(
  state: LayoutState,
  dragHeight: number | null = null,
): Record<string, string> {
  // Las mismas cuentas que `sheetHalfHeight` y `sheetFullHeight`: en móvil el
  // visor mide `100dvh`, igual que el mapa. Donde no cabe la media, quien llama
  // pide la completa.
  const half = `min(${px(SHEET_HALF_MAX_HEIGHT)}, 100dvh - ${px(SHEET_HALF_MAP_ROOM)})`;
  const full = `calc(100dvh - ${px(SHEET_FULL_MAP_ROOM)} - var(--safe-b))`;
  const sheet = (): string => {
    if (dragHeight !== null) return px(dragHeight);
    if (state.isOverview) {
      if (state.tripSheet === 'full') return 'var(--sheet-full)';
      if (state.compactTrip !== undefined) return px(state.compactTrip);
      return state.tripSheet === 'peek' ? px(TRIP_PEEK_HEIGHT) : 'var(--sheet-half)';
    }
    if (!state.isPanelOpen) return px(CARDS_HEIGHT);
    return state.isSheetFull === true ? 'var(--sheet-full)' : 'var(--sheet-half)';
  };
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
    '--icon-btn': px(ICON_BUTTON),
    '--m-attrib-inset': px(MOBILE_ATTRIBUTION_INSET),
    '--m-attrib-gap': px(MOBILE_ATTRIBUTION_GAP),
    '--sheet-half': half,
    '--sheet-full': full,
    '--safe-t': 'env(safe-area-inset-top, 0px)',
    '--safe-b': 'env(safe-area-inset-bottom, 0px)',
    '--safe-l': 'env(safe-area-inset-left, 0px)',
    '--safe-r': 'env(safe-area-inset-right, 0px)',
    '--sheet-h': sheet(),
  };
}
