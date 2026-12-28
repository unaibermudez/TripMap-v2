/** Una posición `[lng, lat]`. */
export type LngLat = readonly number[];

export interface CoverPath {
  /** El atributo `d` de un `<path>`; vacío si solo hay un punto. */
  d: string;
  /** Dónde empieza la ruta, en las mismas coordenadas del dibujo. */
  start: readonly [number, number];
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** Una curva suave por los puntos: recta hasta el medio del primer tramo y cuadráticas por los puntos medios. */
function smoothPath(drawn: readonly (readonly [number, number])[]): string {
  const first = drawn[0];
  const last = drawn[drawn.length - 1];
  if (first === undefined || last === undefined) return '';
  if (drawn.length === 1) return '';
  const middle = (a: readonly [number, number], b: readonly [number, number]): string => `${round((a[0] + b[0]) / 2)},${round((a[1] + b[1]) / 2)}`;
  const second = drawn[1];
  if (drawn.length === 2 || second === undefined) return `M${first.join(',')} L${last.join(',')}`;
  let d = `M${first.join(',')} L${middle(first, second)}`;
  for (let i = 1; i < drawn.length - 1; i++) {
    const current = drawn[i];
    const next = drawn[i + 1];
    if (current !== undefined && next !== undefined) d += ` Q${current.join(',')} ${middle(current, next)}`;
  }
  return `${d} L${last.join(',')}`;
}

/**
 * El trazado de un viaje como un SVG de `width`×`height`: proyecta las posiciones
 * con la longitud encogida por el coseno de la latitud media (para que la isla no
 * se ensanche), las centra con un margen `pad` y las une con una curva suave que
 * pasa por los puntos medios. `null` si no hay puntos.
 */
export function coverPath(trace: readonly LngLat[], width: number, height: number, pad = 24): CoverPath | null {
  const points = trace.filter((point): point is readonly [number, number] => point.length >= 2).map(([lng = 0, lat = 0]) => [lng, lat] as const);
  if (points.length === 0) return null;

  const meanLat = points.reduce((sum, [, lat]) => sum + lat, 0) / points.length;
  const k = Math.cos((meanLat * Math.PI) / 180);
  const projected = points.map(([lng, lat]) => [lng * k, -lat] as const);
  const xs = projected.map(([x]) => x);
  const ys = projected.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const room = { x: width - 2 * pad, y: height - 2 * pad };
  const scale = spanX === 0 && spanY === 0 ? 0 : Math.min(spanX === 0 ? Infinity : room.x / spanX, spanY === 0 ? Infinity : room.y / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const drawn = projected.map(([x, y]) => [round(offsetX + (x - minX) * scale), round(offsetY + (y - minY) * scale)] as const);

  const first = drawn[0];
  if (first === undefined) return null;
  return { d: smoothPath(drawn), start: first };
}

const EARTH_RADIUS = 6378137;
const MAX_LAT = 85.0511;

/** Web Mercator (EPSG:3857), en metros: la proyección de las imágenes de satélite. */
function mercator([lng = 0, lat = 0]: LngLat): readonly [number, number] {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  return [(lng * Math.PI * EARTH_RADIUS) / 180, EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360))];
}

export interface MapCover extends CoverPath {
  /** Imagen de satélite que cubre exactamente el dibujo. */
  imageUrl: string;
}

const IMAGERY = 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/export';
/** Lado mínimo de la zona que se pide: un viaje de una sola ciudad no debe salir a escala de calle. */
const MIN_SPAN = 120_000;

const imageryUrl = ([west, south, east, north]: readonly number[], width: number, height: number): string =>
  `${IMAGERY}?bbox=${west},${south},${east},${north}&bboxSR=3857&imageSR=3857&size=${width},${height}&format=jpg&f=image`;

/**
 * La portada de un viaje sin fotos: una imagen de satélite de la zona (el servicio de Esri que ya usa el
 * visor) con la ruta encima, en el mismo `viewBox` de `width`×`height` para que coincidan. La zona es la de
 * las paradas con un margen `pad` (fracción de cada lado) y la proporción del dibujo. `null` sin puntos.
 */
export function mapCover(trace: readonly LngLat[], width: number, height: number, pad = 0.18): MapCover | null {
  const points = trace.filter((point) => point.length >= 2).map(mercator);
  if (points.length === 0) return null;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];

  const aspect = width / height;
  let spanX = Math.max((maxX - minX) * (1 + 2 * pad), MIN_SPAN);
  let spanY = Math.max((maxY - minY) * (1 + 2 * pad), MIN_SPAN);
  if (spanX / spanY < aspect) spanX = spanY * aspect;
  else spanY = spanX / aspect;
  const [centerX, centerY] = [(minX + maxX) / 2, (minY + maxY) / 2];
  const [west, south] = [Math.round(centerX - spanX / 2), Math.round(centerY - spanY / 2)];
  const [east, north] = [Math.round(centerX + spanX / 2), Math.round(centerY + spanY / 2)];

  const pixels = points.map(([x, y]) => [round(((x - west) / (east - west)) * width), round(((north - y) / (north - south)) * height)] as const);
  const first = pixels[0];
  if (first === undefined) return null;
  const imageUrl = imageryUrl([west, south, east, north], width, height);
  return { imageUrl, d: smoothPath(pixels), start: first };
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapView {
  imageUrl: string;
  /** El `d` de la ruta. */
  d: string;
  /** Las paradas, en píxeles del dibujo. */
  stops: (readonly [number, number])[];
}

/**
 * El mapa de la portada: la imagen de satélite de `width`×`height` píxeles CSS con el viaje encajado en el
 * hueco que dejan libre los `insets` (lo que flota encima). Sin `route`, la curva pasa por las paradas.
 * `density` pide la imagen más grande que el dibujo para las pantallas densas.
 */
export function mapView(
  route: readonly LngLat[],
  stops: readonly LngLat[],
  width: number,
  height: number,
  insets: Insets,
  density = 1,
): MapView | null {
  const usable = (points: readonly LngLat[]) => points.filter((point) => point.length >= 2).map(mercator);
  const dots = usable(stops);
  const line = route.length > 1 ? usable(route) : dots;
  const all = [...line, ...dots];
  if (all.length === 0) return null;

  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const innerWidth = Math.max(width - insets.left - insets.right, 1);
  const innerHeight = Math.max(height - insets.top - insets.bottom, 1);
  /** Metros por píxel. */
  const scale = Math.max((maxX - minX) / innerWidth, (maxY - minY) / innerHeight, MIN_SPAN / Math.max(innerWidth, innerHeight));
  const west = (minX + maxX) / 2 - (insets.left + innerWidth / 2) * scale;
  const north = (minY + maxY) / 2 + (insets.top + innerHeight / 2) * scale;
  const toPixel = ([x, y]: readonly [number, number]) => [round((x - west) / scale), round((north - y) / scale)] as const;
  const bbox = [west, north - height * scale, west + width * scale, north].map(Math.round);
  return {
    imageUrl: imageryUrl(bbox, Math.round(width * density), Math.round(height * density)),
    d: smoothPath(line.map(toPixel)),
    stops: dots.map(toPixel),
  };
}
