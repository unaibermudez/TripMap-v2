interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function parseHex(hex: string): Rgb {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`"${hex}" no es un color #RRGGBB.`);
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function toHex({ r, g, b }: Rgb): string {
  const channel = (value: number) => Math.round(value).toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

/** Luminancia relativa según WCAG 2.x. */
function luminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  const linear = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };

  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sectors: readonly (readonly [number, number, number])[] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r, g, b] = sectors[Math.floor(h / 60) % 6] ?? [0, 0, 0];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

/**
 * Oscurece un color bajando solo la luminosidad HSL, para que siga siendo
 * reconocible como el mismo tono, hasta que contraste al menos `min` con
 * `against`. Sirve para poner texto o iconos blancos encima del color de un
 * capítulo, que en el tema oscuro es claro.
 */
export function darkenForContrast(hex: string, against = '#FFFFFF', min = 3): string {
  if (contrastRatio(hex, against) >= min) return hex;

  const hsl = rgbToHsl(parseHex(hex));
  for (let l = hsl.l; l > 0; l -= 0.005) {
    const candidate = toHex(hslToRgb({ ...hsl, l }));
    if (contrastRatio(candidate, against) >= min) return candidate;
  }
  return '#000000';
}

const DARK_TEXT = '#0C1215';
const LIGHT_TEXT = '#F1F4F5';
const AA = 4.5;

/**
 * El texto que se lee sobre un fondo `#RRGGBB`, para el botón «Siguiente», que
 * se rellena con el color del capítulo (un dato que elige quien crea el viaje).
 * Primero el `basalt` o el `title` de la interfaz, el que más contraste dé si
 * llega a AA (4,5); en los tonos medios, donde ninguno llega, negro o blanco
 * puros, que siempre pasan. Con un valor que no es `#RRGGBB` (una variable CSS,
 * por ejemplo), el oscuro.
 */
export function readableTextOn(background: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return DARK_TEXT;
  const best = (candidates: readonly string[]): string =>
    candidates.reduce((a, b) => (contrastRatio(background, b) > contrastRatio(background, a) ? b : a));

  const themed = best([DARK_TEXT, LIGHT_TEXT]);
  return contrastRatio(background, themed) >= AA ? themed : best(['#000000', '#FFFFFF']);
}
