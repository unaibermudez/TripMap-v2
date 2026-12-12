import { describe, expect, it } from 'vitest';
import type { TripDetails } from '@/lib/tripPatch';
import { tripLoadResult, tripPatchResult } from '@/lib/tripSave';

const trip = { id: 't', version: 3 } as TripDetails;

describe('tripPatchResult', () => {
  it('guarda con el ETag, o con la versión del viaje si no viene', () => {
    expect(tripPatchResult({ status: 200, data: trip, error: undefined, etag: '"4"' })).toEqual({ kind: 'saved', trip, version: '"4"' });
    expect(tripPatchResult({ status: 200, data: trip, error: undefined, etag: null })).toMatchObject({ version: '"3"' });
  });

  it('distingue conflicto, datos no válidos y otros fallos', () => {
    expect(tripPatchResult({ status: 412, data: undefined, error: undefined, etag: null })).toEqual({ kind: 'conflict' });
    expect(tripPatchResult({ status: 422, data: undefined, error: {}, etag: null })).toMatchObject({ kind: 'invalid' });
    expect(tripPatchResult({ status: 403, data: undefined, error: {}, etag: null })).toMatchObject({ kind: 'failed' });
  });
});

describe('tripLoadResult', () => {
  it('lee el viaje o falla con mensaje', () => {
    expect(tripLoadResult({ status: 200, data: trip, error: undefined, etag: '"3"' })).toEqual({ kind: 'loaded', trip, version: '"3"' });
    expect(tripLoadResult({ status: 500, data: undefined, error: undefined, etag: null }).kind).toBe('failed');
  });
});
