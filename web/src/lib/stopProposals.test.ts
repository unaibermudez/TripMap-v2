import { describe, expect, it } from 'vitest';
import { fromDocument, type DraftStop, type ItineraryDocument } from '@/lib/editor';
import {
  acceptResult,
  buildCorrection,
  emptyCorrection,
  batchResult,
  discardResult,
  overLimit,
  overLimitText,
  pendingProposals,
  proposalCard,
  proposalErrors,
  whenLabel,
  withAcceptedStop,
  withStatus,
  type StopProposal,
  type StopProposalBatch,
  bulkNotice,
  acceptAllLabel,
} from '@/lib/stopProposals';

const ID = '11111111-1111-4111-8111-111111111111';

function proposal(extra: Partial<StopProposal> = {}): StopProposal {
  return {
    id: 'p1',
    position: 0,
    lat: 46.589,
    lng: 12.255,
    name: 'Lago di Misurina',
    country: 'IT',
    firstTakenAt: '2027-06-14T09:40:12',
    lastTakenAt: '2027-06-14T11:05:00',
    photoIds: [ID, 'x'],
    status: 'PENDING',
    ...extra,
  };
}

function batch(proposals: StopProposal[]): StopProposalBatch {
  return { id: 'b1', createdAt: '2027-06-20T10:00:00Z', status: 'READY', photosNoise: 2, photosWithoutGps: 0, proposals };
}

describe('overLimit', () => {
  it('no avisa hasta pasar de 50', () => {
    expect(overLimit(50)).toBeNull();
    expect(overLimitText(12)).toBeNull();
  });
  it('dice cuántas entran y cuántas se quedan sin usar', () => {
    expect(overLimit(63)).toEqual({ placed: 50, left: 13 });
    expect(overLimitText(63)).toBe('Solo entran 50 fotos en la parada; las otras 13 se quedan sin usar.');
  });
});

describe('whenLabel', () => {
  it('une la fecha y las horas de cámara sin pasar por Date', () => {
    expect(whenLabel('2027-06-14T09:40:12', '2027-06-14T11:05:00')).toBe('14 jun 2027 · 09:40–11:05');
  });
  it('entre dos días da el rango de fechas', () => {
    expect(whenLabel('2027-06-14T23:50:00', '2027-06-15T00:10:00')).toBe('14–15 jun 2027 · 23:50–00:10');
  });
  it('sin hora de cámara no dice nada', () => {
    expect(whenLabel(null, null)).toBe('');
  });
});

describe('proposalCard', () => {
  it('usa la miniatura de la primera foto y cuenta las fotos', () => {
    const card = proposalCard(proposal());
    expect(card).toMatchObject({ name: 'Lago di Misurina', photoCount: 2, thumb: `/media/${ID}/thumb`, limitNotice: null });
  });
  it('pone un nombre si no se encontró lugar y avisa si hay más de 50 fotos', () => {
    const card = proposalCard(proposal({ name: null, photoIds: Array.from({ length: 51 }, (_, i) => `f${i}`) }));
    expect(card.name).toBe('Lugar sin nombre');
    expect(card.limitNotice).toContain('las otras 1 se quedan sin usar');
  });
});

describe('pendingProposals y withStatus', () => {
  it('deja solo las pendientes con fotos', () => {
    const b = batch([proposal(), proposal({ id: 'p2', status: 'DISCARDED' }), proposal({ id: 'p3', photoIds: [] })]);
    expect(pendingProposals(b).map((p) => p.id)).toEqual(['p1']);
    expect(pendingProposals(null)).toEqual([]);
  });
  it('marca una propuesta como decidida', () => {
    const next = withStatus(batch([proposal()]), 'p1', 'ACCEPTED');
    expect(pendingProposals(next)).toEqual([]);
  });
});

describe('resultados de la API', () => {
  it('un 404 al leer el lote es «sin lote»', () => {
    expect(batchResult({ status: 404, data: undefined, error: undefined })).toEqual({ kind: 'none' });
    expect(batchResult({ status: 500, data: undefined, error: undefined }).kind).toBe('failed');
  });
  it('aceptar sin ETag es un fallo, aunque llegue el cuerpo', () => {
    const data = { stopId: 's9', itinerary: { chapters: [] } };
    expect(acceptResult({ status: 200, data, error: undefined, etag: '"2"' })).toMatchObject({ kind: 'accepted', version: '"2"', stopId: 's9' });
    expect(acceptResult({ status: 200, data, error: undefined, etag: null }).kind).toBe('failed');
  });
  it('distingue 412, 409 y 422', () => {
    const base = { data: undefined, etag: null };
    expect(acceptResult({ ...base, status: 412, error: undefined })).toEqual({ kind: 'conflict' });
    expect(acceptResult({ ...base, status: 409, error: undefined }).kind).toBe('stale');
    const invalid = acceptResult({ ...base, status: 422, error: { errors: [{ pointer: '/name', message: 'Demasiado largo.' }] } });
    expect(invalid).toMatchObject({ kind: 'invalid', errors: [{ pointer: '/name', message: 'Demasiado largo.' }] });
  });
  it('descartar: 204 sale bien y 409 es «ya decidida»', () => {
    expect(discardResult({ status: 204, data: undefined, error: undefined })).toEqual({ kind: 'discarded' });
    expect(discardResult({ status: 409, data: undefined, error: undefined }).kind).toBe('stale');
  });
});

describe('buildCorrection', () => {
  it('sin tocar nada no envía nada', () => {
    expect(buildCorrection(emptyCorrection('Misurina'), 'Misurina')).toEqual({});
  });
  it('envía solo lo cambiado: nombre recortado, capítulo y días enteros', () => {
    const form = { name: '  Lago di Braies ', country: '', chapterId: 'c2', dayStart: '2', dayEnd: '3' };
    expect(buildCorrection(form, 'Misurina')).toEqual({ name: 'Lago di Braies', chapterId: 'c2', dayStart: 2, dayEnd: 3 });
  });
  it('el país va en mayúsculas y solo si cambia o no venía en la propuesta', () => {
    expect(buildCorrection(emptyCorrection('M', 'IT'), 'M', 'IT')).toEqual({});
    expect(buildCorrection({ ...emptyCorrection('M', 'IT'), country: ' at ' }, 'M', 'IT')).toEqual({ country: 'AT' });
    expect(buildCorrection({ ...emptyCorrection('M'), country: 'is' }, 'M')).toEqual({ country: 'IS' });
    expect(buildCorrection({ ...emptyCorrection('M', 'IT'), country: ' ' }, 'M', 'IT')).toEqual({});
  });
  it('un nombre vacío o un día ilegible se omiten', () => {
    expect(buildCorrection({ name: ' ', country: '', chapterId: '', dayStart: '', dayEnd: 'x' }, 'Misurina')).toEqual({});
  });
});

describe('proposalErrors', () => {
  it('reparte los punteros del cuerpo por campo y el resto a la tarjeta', () => {
    const errors = proposalErrors(
      [
        { pointer: '/name', message: 'Nombre no válido.' },
        { pointer: '/dayStart', message: 'Día fuera de rango.' },
        { pointer: '/country', message: 'Falta el país.' },
        { pointer: '/chapters/0/stops/1/name', message: 'Repetido.' },
      ],
      'x',
    );
    expect(errors.fields).toEqual({ name: 'Nombre no válido.', dayStart: 'Día fuera de rango.', country: 'Falta el país.' });
    expect(errors.general).toEqual(['Repetido.']);
  });
  it('sin violaciones usa el mensaje general', () => {
    expect(proposalErrors([], 'Algo falló.').general).toEqual(['Algo falló.']);
  });
});

describe('withAcceptedStop', () => {
  const stop = (id: string, extra: Partial<DraftStop> = {}): DraftStop => ({
    id, slug: id, name: id, title: id, country: 'IS', coords: [0, 0], dayStart: 1, dayEnd: null, body: '', arrivalMode: 'car', arrivalVia: [], photos: [], ...extra,
  });
  const saved: ItineraryDocument = {
    chapters: [{ id: 'c1', title: 'C1', subtitle: null, color: '#c2410c', stops: [stop('n', { arrivalMode: null }), stop('a', { arrivalMode: 'car' })] }],
  };

  it('mete la parada nueva en su sitio del borrador editado y le da la llegada al que era primero', () => {
    const edited = fromDocument({ chapters: [{ id: 'c1', title: 'Editado', subtitle: null, color: '#c2410c', stops: [stop('a', { arrivalMode: null, name: 'Mía' })] }] });
    const next = withAcceptedStop(edited, saved, 'n');
    expect(next.chapters[0]?.title).toBe('Editado');
    expect(next.chapters[0]?.stops.map((s) => [s.id, s.arrivalMode])).toEqual([['n', null], ['a', 'car']]);
    expect(next.chapters[0]?.stops[1]?.name).toBe('Mía');
  });
  it('si el capítulo ya no está, lo añade tal como lo guardó el servidor', () => {
    const next = withAcceptedStop({ chapters: [] }, saved, 'n');
    expect(next.chapters.map((c) => c.id)).toEqual(['c1']);
  });
  describe('en un viaje vacío con un capítulo local sin guardar', () => {
    const fresh: ItineraryDocument = { chapters: [{ id: 'srv', title: 'Capítulo 1', subtitle: null, color: '#c2410c', stops: [stop('n', { arrivalMode: null, dayStart: 2 })] }] };
    const localDraft = (...stops: DraftStop[]) => ({
      chapters: [{ id: 'local', isNew: true, title: 'Capítulo 1', subtitle: null, color: '#c2410c', stops }],
    });

    it('son el mismo capítulo: no se duplica y la parada a medias se conserva', () => {
      const next = withAcceptedStop(localDraft(stop('medias', { dayStart: 3, arrivalMode: null, name: '' })), fresh, 'n');
      expect(next.chapters).toHaveLength(1);
      expect(next.chapters[0]).toMatchObject({ id: 'srv', isNew: false });
      expect(next.chapters[0]?.stops.map((s) => [s.id, s.arrivalMode])).toEqual([['n', null], ['medias', 'car']]);
    });

    it('la nueva va detrás de las de días anteriores, con llegada', () => {
      const next = withAcceptedStop(localDraft(stop('antes', { dayStart: 1, arrivalMode: null })), fresh, 'n');
      expect(next.chapters[0]?.stops.map((s) => [s.id, s.arrivalMode])).toEqual([['antes', null], ['n', 'car']]);
    });
  });
  it('si la parada ya está, no hace nada', () => {
    const draft = fromDocument(saved);
    expect(withAcceptedStop(draft, saved, 'n')).toBe(draft);
  });
});

describe('acciones en bloque', () => {
  it('el texto del botón lleva el número de pendientes', () => {
    expect(acceptAllLabel(3)).toBe('Aceptar las 3');
  });
  it('el resumen solo existe si se ha parado a medias', () => {
    expect(bulkNotice('accept', 3, 3)).toBeNull();
    expect(bulkNotice('accept', 1, 3)).toBe('Se han aceptado 1 de 3 propuestas. Quedan 2 por revisar.');
    expect(bulkNotice('discard', 2, 3)).toBe('Se han descartado 2 de 3 propuestas. Queda 1 por revisar.');
  });
});

describe('proposalCard con el punto movido', () => {
  it('enseña las coordenadas movidas y lo marca', () => {
    const base = proposalCard(proposal());
    const moved = proposalCard(proposal(), [10.5, 45.25]);
    expect(base.moved).toBe(false);
    expect(moved.moved).toBe(true);
    expect(moved.where).not.toBe(base.where);
  });
});
