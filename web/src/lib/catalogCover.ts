/** Una posición `[lng, lat]`. */
export type LngLat = readonly number[];

export interface CoverPath {
  /** El atributo `d` de un `<path>`; vacío si solo hay un punto. */
  d: string;
  /** Dónde empieza la ruta, en las mismas coordenadas del dibujo. */
  start: readonly [number, number];
}

const round = (value: number): number => Math.round(value * 10) / 10;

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
  const last = drawn[drawn.length - 1];
  if (first === undefined || last === undefined) return null;
  if (drawn.length === 1) return { d: '', start: first };
  const middle = (a: readonly [number, number], b: readonly [number, number]): string => `${round((a[0] + b[0]) / 2)},${round((a[1] + b[1]) / 2)}`;
  const second = drawn[1];
  if (drawn.length === 2 || second === undefined) return { d: `M${first.join(',')} L${last.join(',')}`, start: first };
  let d = `M${first.join(',')} L${middle(first, second)}`;
  for (let i = 1; i < drawn.length - 1; i++) {
    const current = drawn[i];
    const next = drawn[i + 1];
    if (current !== undefined && next !== undefined) d += ` Q${current.join(',')} ${middle(current, next)}`;
  }
  return { d: `${d} L${last.join(',')}`, start: first };
}
