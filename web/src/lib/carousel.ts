/** Lo puro del carrusel de tarjetas de móvil. */

/** A cuántas tarjetas de la activa se cargan las fotos: en un viaje largo, no todas. */
const PHOTO_RADIUS = 2;

export interface CardBox {
  left: number;
  width: number;
}

/** El `scrollLeft` que deja la tarjeta centrada en un carrusel de ancho `viewport`. */
export function centeredScroll(card: CardBox, viewport: number): number {
  return Math.max(0, card.left - (viewport - card.width) / 2);
}

/** La tarjeta cuyo centro cae más cerca del centro de lo que se ve. */
export function centeredCard(cards: readonly CardBox[], scrollLeft: number, viewport: number): number {
  const center = scrollLeft + viewport / 2;
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  cards.forEach((card, index) => {
    const current = Math.abs(card.left + card.width / 2 - center);
    if (current < distance) {
      best = index;
      distance = current;
    }
  });
  return best;
}

export function isPhotoNear(index: number, ...around: readonly number[]): boolean {
  return around.some((other) => Math.abs(index - other) <= PHOTO_RADIUS);
}
