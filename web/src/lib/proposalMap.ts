import type { FeatureCollection, Point } from 'geojson';
import type { LayerSpec } from '@/lib/mapLayers';
import { pendingProposals, type StopProposal, type StopProposalBatch } from '@/lib/stopProposals';

export const PROPOSAL_SOURCE = 'proposal-points';
export const PROPOSAL_LAYER = 'proposal-circles';
export const PROPOSAL_IMAGE = 'proposal-ring';
export const PROPOSAL_IMAGE_FOCUSED = 'proposal-ring-focused';
export const PROPOSAL_COLOR = '#8ecbff';

/** Dónde está una propuesta: el punto que ha movido quien revisa o, si no, el del servidor. */
export type MovedPoints = Readonly<Record<string, readonly [number, number]>>;

export function proposalCoords(proposal: StopProposal, moved: MovedPoints): [number, number] {
  const point = moved[proposal.id];
  return point === undefined ? [proposal.lng, proposal.lat] : [point[0], point[1]];
}

export interface ProposalPointProperties {
  id: string;
  focused: boolean;
}

/**
 * Los círculos del mapa: una propuesta pendiente por punto. Solo hay círculos con el panel
 * abierto; al aceptar o descartar la propuesta deja de estar pendiente y desaparece.
 */
export function proposalPoints(
  batch: StopProposalBatch | null,
  open: boolean,
  moved: MovedPoints,
  focusedId: string | null,
): FeatureCollection<Point, ProposalPointProperties> {
  const proposals = open ? pendingProposals(batch) : [];
  return {
    type: 'FeatureCollection',
    features: proposals.map((proposal) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: proposalCoords(proposal, moved) },
      properties: { id: proposal.id, focused: proposal.id === focusedId },
    })),
  };
}

/** `[oeste, sur, este, norte]` de los círculos; `null` si no hay ninguno. */
export function proposalBounds(points: FeatureCollection<Point, ProposalPointProperties>): [number, number, number, number] | null {
  let bounds: [number, number, number, number] | null = null;
  for (const { geometry: { coordinates: [lng, lat] } } of points.features) {
    if (lng === undefined || lat === undefined) continue;
    bounds = bounds === null ? [lng, lat, lng, lat] : [Math.min(bounds[0], lng), Math.min(bounds[1], lat), Math.max(bounds[2], lng), Math.max(bounds[3], lat)];
  }
  return bounds;
}

/** La propuesta de ese círculo, o `null` si el feature no es uno de los nuestros. */
export function proposalIdOf(properties: unknown): string | null {
  if (typeof properties !== 'object' || properties === null || !('id' in properties)) return null;
  const id: unknown = properties.id;
  return typeof id === 'string' && id !== '' ? id : null;
}

export interface RingOptions {
  /** Lado del cuadrado, en píxeles de imagen. */
  size: number;
  radius: number;
  stroke: number;
  /** Trazos por vuelta y fracción de cada trazo que se pinta (el resto es hueco). */
  dashes: number;
  dashFill: number;
  /** Opacidad del relleno, de 0 a 1. */
  fillAlpha: number;
}

export const RING = { size: 80, radius: 28, stroke: 5, dashes: 12, dashFill: 0.6, fillAlpha: 0.16, pixelRatio: 2 } as const;
export const RING_FOCUSED: RingOptions = { ...RING, stroke: 7, dashFill: 0.7, fillAlpha: 0.34 };

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * Un anillo de trazos como imagen RGBA para `map.addImage`. `circle` de MapLibre no admite
 * borde discontinuo y un `line` con `line-dasharray` sobre un polígono tendría el radio en
 * metros, no en píxeles: crecería con el zoom. Una imagen mide siempre lo mismo, y un
 * símbolo da además un área de arrastre generosa. Se calcula aquí, píxel a píxel y sin DOM,
 * para poder probarla; el borde se suaviza por distancia al arco.
 */
export function dashedRing(options: RingOptions, hex: string = PROPOSAL_COLOR): { width: number; height: number; data: Uint8ClampedArray } {
  const { size, radius, stroke, dashes, dashFill, fillAlpha } = options;
  const [red, green, blue] = hexToRgb(hex);
  const data = new Uint8ClampedArray(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const distance = Math.hypot(dx, dy);
      const turn = (Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1;
      const inDash = (turn * dashes) % 1 < dashFill;
      const edge = Math.min(Math.max(stroke / 2 + 0.5 - Math.abs(distance - radius), 0), 1);
      const ring = inDash ? edge : 0;
      const fill = distance < radius ? fillAlpha : 0;
      const alpha = ring + fill * (1 - ring);
      const at = (y * size + x) * 4;
      data[at] = red;
      data[at + 1] = green;
      data[at + 2] = blue;
      data[at + 3] = Math.round(alpha * 255);
    }
  }
  return { width: size, height: size, data };
}

export function proposalLayers(): LayerSpec[] {
  return [
    {
      id: PROPOSAL_LAYER,
      type: 'symbol',
      source: PROPOSAL_SOURCE,
      layout: {
        'icon-image': ['case', ['get', 'focused'], PROPOSAL_IMAGE_FOCUSED, PROPOSAL_IMAGE],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': 1,
        'symbol-sort-key': ['case', ['get', 'focused'], 1, 0],
      },
    },
  ];
}
