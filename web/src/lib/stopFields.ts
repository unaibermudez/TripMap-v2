/** Un campo numérico vacío o ilegible es `NaN`: el esquema lo rechaza y el input lo pinta vacío. */
export function parseNumber(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

export function numberText(value: number | undefined): string {
  return value === undefined || Number.isNaN(value) ? '' : String(value);
}

export type Axis = 'lon' | 'lat';

const INDEX: Record<Axis, number> = { lon: 0, lat: 1 };

export function coordText(coords: readonly number[], axis: Axis): string {
  return numberText(coords[INDEX[axis]]);
}

/**
 * Escribe una de las dos coordenadas (`[lon, lat]`). Si falta una, esa queda
 * como `NaN` para no mover la otra de sitio; si faltan las dos, `[]`.
 */
export function setCoord(coords: readonly number[], axis: Axis, text: string): number[] {
  const next = [coords[0] ?? Number.NaN, coords[1] ?? Number.NaN];
  next[INDEX[axis]] = parseNumber(text);
  return next.every(Number.isNaN) ? [] : next;
}
