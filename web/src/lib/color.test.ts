import { describe, expect, it } from 'vitest';
import { contrastRatio, darkenForContrast, readableTextOn } from '@/lib/color';
import { islandia } from '@/fixtures/islandia';

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  if (r === undefined || g === undefined || b === undefined) throw new Error(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

describe('contrastRatio', () => {
  it('calcula el contraste WCAG', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#B07A16', '#FFFFFF')).toBeCloseTo(3.7, 1);
  });

  it('no depende del orden', () => {
    expect(contrastRatio('#FFFFFF', '#B07A16')).toBe(contrastRatio('#B07A16', '#FFFFFF'));
  });
});

describe('darkenForContrast', () => {
  it('deja los colores de los capítulos con al menos 3:1 contra el blanco', () => {
    for (const chapter of islandia.chapters) {
      const darkened = darkenForContrast(chapter.color);
      expect(contrastRatio(darkened, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }
  });

  it('conserva el tono', () => {
    for (const color of ['#E2B35C', '#8EC9D6']) {
      expect(Math.abs(hue(darkenForContrast(color)) - hue(color))).toBeLessThan(3);
    }
  });

  it('funciona con un color casi blanco', () => {
    const darkened = darkenForContrast('#FAFAF5');
    expect(contrastRatio(darkened, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(darkened).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('devuelve tal cual un color que ya contrasta', () => {
    expect(darkenForContrast('#1E3A8A')).toBe('#1E3A8A');
  });

  it('respeta otro mínimo', () => {
    expect(contrastRatio(darkenForContrast('#8EC9D6', '#FFFFFF', 4.5), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('readableTextOn', () => {
  it('elige texto oscuro sobre colores claros y claro sobre oscuros', () => {
    expect(readableTextOn('#E2B35C')).toBe('#0C1215');
    expect(readableTextOn('#FFFFFF')).toBe('#0C1215');
    expect(readableTextOn('#1F3A5F')).toBe('#F1F4F5');
    expect(readableTextOn('#000000')).toBe('#F1F4F5');
  });

  it('con un valor que no es #RRGGBB usa el oscuro', () => {
    expect(readableTextOn('var(--color-title)')).toBe('#0C1215');
  });

  it('alcanza AA (4,5) con los colores de capítulo del viaje de ejemplo', () => {
    for (const chapter of islandia.chapters) {
      expect(contrastRatio(chapter.color, readableTextOn(chapter.color))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('alcanza AA con una malla de colores, incluidos los medios', () => {
    for (let r = 0; r <= 255; r += 51) {
      for (let g = 0; g <= 255; g += 51) {
        for (let b = 0; b <= 255; b += 51) {
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          expect(contrastRatio(hex, readableTextOn(hex))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
