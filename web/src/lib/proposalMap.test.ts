import { describe, expect, it } from 'vitest';
import { dashedRing, proposalBounds, proposalCoords, proposalIdOf, proposalLayers, proposalPoints, RING, RING_FOCUSED } from '@/lib/proposalMap';
import type { StopProposal, StopProposalBatch } from '@/lib/stopProposals';

const proposal = (id: string, lng: number, lat: number, extra: Partial<StopProposal> = {}): StopProposal => ({
  id, position: 0, lat, lng, name: id, country: 'IT', firstTakenAt: null, lastTakenAt: null, photoIds: ['f1'], status: 'PENDING', ...extra,
});
const batch = (...proposals: StopProposal[]): StopProposalBatch => ({ id: 'b', createdAt: '2027-01-01T00:00:00Z', status: 'READY', photosNoise: 0, photosWithoutGps: 0, proposals });

describe('proposalPoints', () => {
  it('pinta una propuesta pendiente por punto y marca la enfocada', () => {
    const points = proposalPoints(batch(proposal('a', 12, 46), proposal('b', 11, 45)), true, {}, 'b');
    expect(points.features.map((f) => [f.properties.id, f.properties.focused, f.geometry.coordinates])).toEqual([
      ['a', false, [12, 46]],
      ['b', true, [11, 45]],
    ]);
  });

  it('no pinta nada con el panel cerrado ni sin lote', () => {
    expect(proposalPoints(batch(proposal('a', 1, 1)), false, {}, null).features).toEqual([]);
    expect(proposalPoints(null, true, {}, null).features).toEqual([]);
  });

  it('las decididas o sin fotos no tienen círculo', () => {
    const points = proposalPoints(batch(proposal('a', 1, 1, { status: 'ACCEPTED' }), proposal('b', 2, 2, { status: 'DISCARDED' }), proposal('c', 3, 3, { photoIds: [] }), proposal('d', 4, 4)), true, {}, null);
    expect(points.features.map((f) => f.properties.id)).toEqual(['d']);
  });

  it('usa el punto movido en vez del del servidor', () => {
    const points = proposalPoints(batch(proposal('a', 12, 46)), true, { a: [13.5, 47.25] }, null);
    expect(points.features[0]?.geometry.coordinates).toEqual([13.5, 47.25]);
    expect(proposalCoords(proposal('a', 12, 46), { a: [1, 2] })).toEqual([1, 2]);
    expect(proposalCoords(proposal('a', 12, 46), { z: [1, 2] })).toEqual([12, 46]);
  });
});

describe('proposalBounds', () => {
  it('abarca todos los círculos', () => {
    expect(proposalBounds(proposalPoints(batch(proposal('a', 12, 46), proposal('b', 10, 48)), true, {}, null))).toEqual([10, 46, 12, 48]);
  });
  it('sin círculos es null', () => {
    expect(proposalBounds(proposalPoints(null, true, {}, null))).toBeNull();
  });
});

describe('proposalIdOf', () => {
  it('lee el id y descarta lo que no es nuestro', () => {
    expect(proposalIdOf({ id: 'p1' })).toBe('p1');
    expect(proposalIdOf({ id: '' })).toBeNull();
    expect(proposalIdOf({ id: 3 })).toBeNull();
    expect(proposalIdOf(undefined)).toBeNull();
  });
});

describe('dashedRing', () => {
  const alphaAt = (image: ReturnType<typeof dashedRing>, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3] ?? -1;
  const ring = dashedRing(RING);

  it('tiene el tamaño pedido y el color #8ecbff', () => {
    expect(ring.width).toBe(RING.size);
    expect(ring.data).toHaveLength(RING.size * RING.size * 4);
    const at = (Math.round((RING.size - 1) / 2) * RING.size + Math.round((RING.size - 1) / 2) + RING.radius) * 4;
    expect([...ring.data.slice(at, at + 3)]).toEqual([0x8e, 0xcb, 0xff]);
  });

  it('el borde es discontinuo: hay trazos opacos y huecos a lo largo de la circunferencia', () => {
    const c = (RING.size - 1) / 2;
    const samples = Array.from({ length: 360 }, (_, degrees) => {
      const angle = (degrees * Math.PI) / 180;
      return alphaAt(ring, Math.round(c + Math.cos(angle) * RING.radius), Math.round(c + Math.sin(angle) * RING.radius));
    });
    const dashed = samples.filter((a) => a > 200).length;
    const gaps = samples.filter((a) => a < 60).length;
    expect(dashed).toBeGreaterThan(120);
    expect(gaps).toBeGreaterThan(80);
    let transitions = 0;
    samples.forEach((a, i) => {
      if (a > 200 !== (samples[(i + 1) % samples.length] ?? 0) > 200) transitions += 1;
    });
    expect(transitions).toBeGreaterThanOrEqual(RING.dashes);
  });

  it('el relleno es translúcido y fuera del anillo no hay nada', () => {
    const c = Math.round((RING.size - 1) / 2);
    expect(alphaAt(ring, c, c)).toBe(Math.round(RING.fillAlpha * 255));
    expect(alphaAt(ring, 0, 0)).toBe(0);
  });

  it('la enfocada se rellena más', () => {
    const c = Math.round((RING.size - 1) / 2);
    expect(alphaAt(dashedRing(RING_FOCUSED), c, c)).toBeGreaterThan(alphaAt(ring, c, c));
  });
});

describe('proposalLayers', () => {
  it('es una capa de símbolos sobre la fuente de propuestas', () => {
    const [layer] = proposalLayers();
    expect(layer?.type).toBe('symbol');
  });
});
