import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadTrip, TripDataError } from '@/lib/loader';

/**
 * Los casos de `contract-fixtures/itinerary` son los mismos que recorre JUnit.
 * Aquí basta con que el cliente acepte los válidos y rechace los inválidos;
 * los marcados `serverOnly` son reglas que solo comprueba el servidor.
 */
const ROOT = fileURLToPath(new URL('../../../contract-fixtures/itinerary/', import.meta.url));

interface Fixture {
  description: string;
  serverOnly?: boolean;
  expected?: { pointer: string; code: string }[];
  document: unknown;
}

function load(kind: 'valid' | 'invalid'): [string, Fixture][] {
  return readdirSync(`${ROOT}${kind}`)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => [file, JSON.parse(readFileSync(`${ROOT}${kind}/${file}`, 'utf8')) as Fixture]);
}

/** El documento no lleva título ni fecha de inicio: son metadatos del viaje. */
function asTrip(fixture: Fixture): unknown {
  return { title: 'Fixture', ...(fixture.document as object) };
}

/** `  chapters.0.stops.1.dayEnd: msg` pasa a `/chapters/0/stops/1/dayEnd`. */
function pointersOf(error: TripDataError): string[] | undefined {
  if (!error.message.startsWith('Los datos del viaje no cumplen el esquema')) return undefined;
  return error.message
    .split('\n')
    .slice(1)
    .map((line) => /^ {2}(\S*): /.exec(line)?.[1] ?? '')
    .map((path) => (path === '(raíz)' ? '' : `/${path.split('.').join('/')}`));
}

function rejection(fixture: Fixture): TripDataError {
  try {
    loadTrip(asTrip(fixture));
  } catch (error) {
    if (error instanceof TripDataError) return error;
    throw error;
  }
  throw new Error('El loader aceptó un documento inválido.');
}

describe('contract-fixtures/itinerary: válidos', () => {
  for (const [name, fixture] of load('valid')) {
    if (fixture.serverOnly) {
      it.skip(`${name} (solo servidor)`, () => {});
      continue;
    }
    it(name, () => {
      expect(() => loadTrip(asTrip(fixture))).not.toThrow();
    });
  }
});

describe('contract-fixtures/itinerary: inválidos', () => {
  for (const [name, fixture] of load('invalid')) {
    if (fixture.serverOnly) {
      it.skip(`${name} (solo servidor)`, () => {});
      continue;
    }
    it(name, () => {
      const error = rejection(fixture);
      const first = fixture.expected?.[0]?.pointer;
      const pointers = pointersOf(error);
      // Las reglas de coherencia del loader (ids repetidos, llegadas) solo
      // nombran entidades, no un campo: ahí basta con el rechazo.
      if (pointers !== undefined && first !== undefined) {
        expect(pointers).toContain(first);
      }
    });
  }
});
