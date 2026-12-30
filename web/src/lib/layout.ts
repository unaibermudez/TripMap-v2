/**
 * Medidas del armazón «Basalto», en píxeles CSS. Son la única fuente: la
 * interfaz las lee como variables CSS (`layoutCssVars`) y la cámara del mapa las
 * usa para no dejar la parada debajo de una placa (`cameraPadding`).
 */

/** Por debajo de este ancho la interfaz es la de móvil (el `md` de Tailwind). */
const MOBILE_MAX_WIDTH = 768;

/**
 * Desde este ancho el panel es el ancho y la barra de controles lleva sus textos.
 */
const WIDE_MIN_WIDTH = 1140;

/** Alto del visor en móvil, que no tiene cabecera: la ventana entera. */
export const viewerHeight = (): number => window.innerHeight;

/** Escritorio: separación de lo que flota con el borde y con el panel. */
const MARGIN = 12;
/** La fila de los días y la cuenta, arriba. */
const TOP_ROW = 44;
/** Aire entre el viaje y lo que lo rodea en la vista general. */
const OVERVIEW_AIR = 24;
/** El panel izquierdo, por debajo de `WIDE_MIN_WIDTH` y desde ahí. */
const PANEL_WIDTH_NARROW = 360;
const PANEL_WIDTH = 408;
/** La columna de controles del escritorio: separación con el borde derecho y con el de abajo. */
const CONTROLS_INSET = 16;
const CONTROLS_BOTTOM = 32;
/** El alto de la tarjeta de la parada, la del carrusel y la del panel plegado. */
const CARD_HEIGHT = 136;
/**
 * Opacidad del fondo de las placas. En la vista general sube un poco, como en
 * el diseño, que la pinta sobre Positron.
 */
const PLATE_ALPHA = 0.9;
const OVERVIEW_PLATE_ALPHA = 0.92;
/** Hueco entre la atribución y lo que tiene debajo o al lado. */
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
const MOBILE_ATTRIBUTION_GAP = 6;
/** La atribución en dos líneas con su separación, y algo de aire. */
const MOBILE_ATTRIBUTION_ROOM = 45;
const MOBILE_ATTRIBUTION_INSET = 8;
/** El carrusel de tarjetas: 4 px arriba, la tarjeta (136) y 20 px abajo. */
export const CARDS_HEIGHT = 160;
/** La foto de la tarjeta al llegar, apaisada y vertical, y el texto que lleva debajo. */
const CARD_PHOTO_LANDSCAPE = 250;
const CARD_PHOTO_PORTRAIT = 420;
const CARD_PHOTO_TEXT = 142;
/** Por debajo de esto no merece la pena crecer: la tarjeta se queda como está. */
const CARD_PHOTO_MIN = 140;
/**
 * El mapa que la tarjeta crecida deja ver: los días, el aviso sin conexión, el botón de capas
 * y, entre ellos y la atribución, el marcador con el nombre de la parada.
 */
const CARD_PHOTO_MAP_ROOM = 264;
const SHEET_HALF_MAX_HEIGHT = 484;
/** Por debajo de esto la hoja a media altura no deja sitio a su contenido. */
const SHEET_HALF_MIN_HEIGHT = 280;
/** Por debajo de este alto «Centrar» va al lado del botón de capas (`MapControls`). */
const LOW_HEIGHT = 480;
/** El mapa que queda entre los días y la hoja a media altura: caben capas y «Centrar». */
const SHEET_HALF_MAP_CONTROLS = 164;
const SHEET_HALF_MAP_ROOM = MOBILE_TOP_WITH_DAYS + SHEET_HALF_MAP_CONTROLS + 2 * MOBILE_MARGIN;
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
/**
 * Aire bajo el viaje en móvil: la franja de la atribución, que ocupa dos líneas
 * (6 px de hueco y 32 de alto, global.css), y medio marcador.
 */
const MOBILE_OVERVIEW_BOTTOM = 52;

export interface Size {
  width: number;
  height: number;
}

interface LayoutState {
  isOverview: boolean;
  isPanelOpen: boolean;
  /** El panel de escritorio plegado. */
  isPanelFolded?: boolean;
  /** La hoja de móvil a altura completa; solo cuenta con `isPanelOpen`. */
  isSheetFull?: boolean;
  /** Portada: la cámara la encuadra igual que la vista general. */
  isIntro?: boolean;
  /** La hoja del viaje en móvil (portada y vista general). */
  tripSheet?: TripSheetSize;
  /** `tripCompactHeight` de la ventana, para las variables CSS. */
  compactTrip?: number | undefined;
  /** En móvil, el alto de la hoja del cierre del viaje (`endSheetHeight`). */
  endSheet?: number | undefined;
  /** En móvil, la ficha del viaje tiene fila de acciones bajo el botón principal. */
  hasActionRow?: boolean;
  /** En móvil, hay fila de días bajo el buscador. */
  hasDayChips?: boolean;
  /** Ancho de la ventana: en escritorio decide el del panel. */
  width?: number;
  /** En móvil, el alto de la foto de la tarjeta crecida (`cardPhotoHeight`); 0 si no crece. */
  cardPhotoHeight?: number;
  /** En móvil, en la última parada va sobre las tarjetas «Ver el viaje entero». */
  finishButton?: boolean;
}

export type TripSheetSize = 'peek' | 'half' | 'full';

/** La hoja del viaje donde no cabe la media altura: asa, título, resumen y las dos filas de acciones. */
const TRIP_COMPACT_HEIGHT = 200;
/** Sin fila de acciones bajo el principal (un enlace secreto). */
const TRIP_COMPACT_SINGLE_HEIGHT = 144;
/** Lo mismo en apaisado, con las acciones al lado del título. */
const TRIP_COMPACT_ROW_HEIGHT = 92;
const COMPACT_ROW_MIN_WIDTH = 560;
/** Lo que crece la cabecera cuando el autor es un enlace, para que sus 44 px no pisen el título. */
const TRIP_AUTHOR_LINK_EXTRA = 12;

/** Si en la hoja compacta las acciones van en la fila del título. */
export function isCompactRow({ width, height }: Size): boolean {
  return height < LOW_HEIGHT && width >= COMPACT_ROW_MIN_WIDTH;
}

/**
 * La altura con la que abre la hoja del viaje en una ventana baja, o `undefined`
 * si cabe la media altura. Sustituye a la recogida y a la media.
 */
export function tripCompactHeight(size: Size, hasActionRow = true, hasAuthorLink = false): number | undefined {
  if (hasHalfSheet(size.height)) return undefined;
  if (isCompactRow(size)) return TRIP_COMPACT_ROW_HEIGHT;
  return (hasActionRow ? TRIP_COMPACT_HEIGHT : TRIP_COMPACT_SINGLE_HEIGHT) + (hasAuthorLink ? TRIP_AUTHOR_LINK_EXTRA : 0);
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

/** El ancho del panel izquierdo del escritorio. */
export function panelWidth(width: number): number {
  return width >= WIDE_MIN_WIDTH ? PANEL_WIDTH : PANEL_WIDTH_NARROW;
}

/** Lo que ocupan arriba y abajo del panel lo que no es la foto, como mínimo. */
const PANEL_PHOTO_REST = 430;
const PANEL_PHOTO_MIN = 160;

/**
 * El alto de la foto principal del panel, a todo su ancho: una apaisada va en
 * una caja de 4:3 y una vertical con sus proporciones, sin dejar sin sitio al
 * nombre y al relato. Sale de sus medidas, así que no hay saltos mientras carga.
 */
export function panelPhotoHeight({ width, height }: Size, photo: Size): number {
  const ratio = photo.height > photo.width ? photo.height / photo.width : 3 / 4;
  const natural = Math.round(panelWidth(width) * ratio);
  return Math.max(PANEL_PHOTO_MIN, Math.min(natural, height - PANEL_PHOTO_REST));
}

/** El alto de la foto en la tarjeta de móvil al llegar; 0 si la tarjeta no crece. */
export function cardPhotoHeight(photo: Size | undefined, viewportHeight: number): number {
  if (photo === undefined) return 0;
  const wanted = photo.height > photo.width ? CARD_PHOTO_PORTRAIT : CARD_PHOTO_LANDSCAPE;
  const height = Math.min(wanted, viewportHeight - CARD_PHOTO_TEXT - CARD_PHOTO_MAP_ROOM);
  return height < CARD_PHOTO_MIN ? 0 : height;
}

/** El alto de la tarjeta crecida. */
export const grownCardHeight = (photoHeight: number): number => photoHeight + CARD_PHOTO_TEXT;

/** Lo que ocupa el carrusel: la tarjeta, 4 px encima y 20 debajo. */
export function cardsHeight(photoHeight = 0): number {
  return photoHeight === 0 ? CARDS_HEIGHT : grownCardHeight(photoHeight) + CARDS_HEIGHT - CARD_HEIGHT;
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

/** Lo que hay que bajar como poco la hoja a media altura para que se recoja. */
const SHEET_CLOSE_DRAG = 60;

/**
 * La altura recogida con la que encaja la hoja de la parada: la de las tarjetas. Con la
 * tarjeta crecida puede igualar o pasar la media altura, y entonces cualquier roce la cerraría.
 */
export function closedSheetHeight(photoHeight: number, viewportHeight: number): number {
  const highest = sheetHalfHeight(viewportHeight) - 2 * SHEET_CLOSE_DRAG;
  return Math.max(CARDS_HEIGHT, Math.min(cardsHeight(photoHeight), highest));
}

/** A partir de esta velocidad (px/ms) al soltar manda el sentido del gesto. */
const FLING_SPEED = 0.35;

/**
 * La altura en la que se queda la hoja al soltarla. Con un gesto rápido, el
 * siguiente encaje en ese sentido (`velocity` en px/ms, positiva hacia arriba);
 * si no, el más cercano de los tres.
 */
export function snapSheet(height: number, viewportHeight: number, closedHeight = CARDS_HEIGHT, velocity = 0): SheetSize {
  const half = sheetHalfHeight(viewportHeight);
  if (Math.abs(velocity) > FLING_SPEED) {
    const middle: [SheetSize, number][] = hasHalfSheet(viewportHeight) ? [['half', half]] : [];
    const snaps: [SheetSize, number][] = [['closed', closedHeight], ...middle, ['full', sheetFullHeight(viewportHeight)]];
    if (velocity > 0) return snaps.find(([, snap]) => snap > height + 1)?.[0] ?? 'full';
    return snaps.reverse().find(([, snap]) => snap < height - 1)?.[0] ?? 'closed';
  }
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
/** El botón «Ver el viaje entero» con su separación de la tarjeta. */
const FINISH_BUTTON_ROOM = 60;

function cardsWithFinish(state: Pick<LayoutState, 'cardPhotoHeight' | 'finishButton'>): number {
  return cardsHeight(state.cardPhotoHeight) + (state.finishButton === true ? FINISH_BUTTON_ROOM : 0);
}

function mobileBottom(size: Size, state: LayoutState): number {
  if (state.isOverview) {
    if (state.endSheet !== undefined) return state.endSheet;
    return tripCompactHeight(size, state.hasActionRow) ?? (state.tripSheet === 'peek' ? TRIP_PEEK_HEIGHT : sheetHalfHeight(size.height));
  }
  if (state.isPanelOpen && hasHalfSheet(size.height)) return sheetHalfHeight(size.height);
  // Con la tarjeta crecida o el botón del final queda poco mapa, y la atribución
  // taparía el nombre de la parada o la ruta.
  const attribution = (state.cardPhotoHeight ?? 0) > 0 || state.finishButton === true ? MOBILE_ATTRIBUTION_ROOM : 0;
  return cardsWithFinish(state) + attribution;
}

/**
 * El hueco de mapa que queda libre de placas, como padding de la cámara: así la
 * parada enfocada cae en el centro de lo que se ve, no debajo de la tarjeta.
 */
/** La hoja del cierre con las dos salidas y sin foto; lo que suma la foto y lo que quita cada salida. */
const END_SHEET = 262;
const END_SHEET_PHOTO = 228;
const END_SHEET_EXIT = 56;
/** El mapa que se deja ver como mínimo entre la barra de arriba y la hoja. */
const END_MAP_ROOM = 120;

/** En móvil, lo que mide la hoja del cierre según lo que lleva; si no cabe, se desplaza por dentro. */
export function endSheetHeight(height: number, { hasPhoto, exits }: { hasPhoto: boolean; exits: number }): number {
  const content = END_SHEET + (hasPhoto ? END_SHEET_PHOTO : 0) - END_SHEET_EXIT * (2 - exits);
  return Math.min(content, height - MOBILE_TOP_WITH_DAYS - END_MAP_ROOM);
}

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

  // Los días y la cuenta van arriba y la columna de controles a la derecha. A la
  // izquierda, el panel; plegado, solo queda la tarjeta, abajo.
  const folded = state.isPanelFolded === true;
  return {
    top: MARGIN + TOP_ROW + MARGIN,
    right: CONTROLS_INSET + ICON_BUTTON + MARGIN,
    bottom: folded ? CONTROLS_BOTTOM + CARD_HEIGHT + CONTROLS_INSET : CONTROLS_BOTTOM,
    left: (folded ? 0 : panelWidth(size.width)) + OVERVIEW_AIR,
  };
}

export function focusZoom(width: number): number {
  return isMobileWidth(width) ? FOCUS_ZOOM_MOBILE : FOCUS_ZOOM_DESKTOP;
}

/**
 * El padding con el que se encuadra el viaje entero: el de la cámara más aire.
 * En móvil, además, se deja libre el lado del botón de capas.
 */
export function overviewFitPadding(size: Size, padding: Padding): Padding {
  if (!isMobileWidth(size.width)) return growPadding(padding, OVERVIEW_AIR);
  return {
    top: padding.top + MOBILE_MARGIN,
    right: padding.right + ICON_BUTTON + MOBILE_MARGIN,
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
      if (state.endSheet !== undefined) return px(state.endSheet);
      if (state.compactTrip !== undefined) return px(state.compactTrip);
      return state.tripSheet === 'peek' ? px(TRIP_PEEK_HEIGHT) : 'var(--sheet-half)';
    }
    if (!state.isPanelOpen) return px(cardsWithFinish(state));
    return state.isSheetFull === true ? 'var(--sheet-full)' : 'var(--sheet-half)';
  };

  return {
    '--margin': px(MARGIN),
    '--panel-w': px(panelWidth(state.width ?? WIDE_MIN_WIDTH)),
    '--minimap-w': px(MINIMAP_WIDTH),
    '--plate-alpha': String(state.isOverview ? OVERVIEW_PLATE_ALPHA : PLATE_ALPHA),
    '--attrib-left': px((state.isPanelFolded === true ? 0 : panelWidth(state.width ?? WIDE_MIN_WIDTH)) + ATTRIBUTION_GAP),
    '--attrib-bottom': px(ATTRIBUTION_GAP),
    // Sin meterse debajo de la columna de controles.
    '--attrib-right': px(CONTROLS_INSET + ICON_BUTTON + ATTRIBUTION_GAP),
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
