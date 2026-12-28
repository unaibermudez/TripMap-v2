import { describe, expect, it } from 'vitest';
import { centeredCard, centeredScroll, isPhotoNear } from '@/lib/carousel';

// Carrusel de 390 px: tarjetas de 338 con 26 de relleno y 10 de separación.
const CARDS = [0, 1, 2].map((i) => ({ left: 26 + i * 348, width: 338 }));
const card = (i: number) => ({ left: 26 + i * 348, width: 338 });

describe('carrusel', () => {
  it('centra cada tarjeta, sin pasar del principio', () => {
    expect(centeredScroll(card(0), 390)).toBe(0);
    expect(centeredScroll(card(2), 390)).toBe(696);
  });

  it('la centrada es la más cercana al centro de lo que se ve', () => {
    expect(centeredCard(CARDS, 0, 390)).toBe(0);
    expect(centeredCard(CARDS, 170, 390)).toBe(0);
    expect(centeredCard(CARDS, 180, 390)).toBe(1);
    expect(centeredCard(CARDS, 696, 390)).toBe(2);
  });

  it('solo carga las fotos a dos tarjetas de la activa o de la que pasa', () => {
    expect(isPhotoNear(12, 10, 30)).toBe(true);
    expect(isPhotoNear(31, 10, 30)).toBe(true);
    expect(isPhotoNear(20, 10, 30)).toBe(false);
  });
});
