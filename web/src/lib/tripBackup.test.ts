import { describe, expect, it } from 'vitest';
import { omittedPhotosText, restoreResult, RESTORE_UNKNOWN, savedAtText } from '@/lib/tripBackup';

const answer = (status: number, error?: unknown) => restoreResult({ status, data: undefined, error });

describe('restoreResult', () => {
  it('restaurado, con las fotos que ya no estaban', () => {
    expect(restoreResult({ status: 200, data: { omittedPhotos: 2 }, error: undefined })).toEqual({ kind: 'restored', omittedPhotos: 2 });
  });

  it('distingue el conflicto y la copia caducada', () => {
    expect(answer(412)).toEqual({ kind: 'conflict' });
    expect(answer(404, { type: 'urn:tripmap:problem:backup-not-found' })).toEqual({ kind: 'gone' });
    expect(answer(404, { type: 'urn:tripmap:problem:not-found' })).toMatchObject({ kind: 'failed' });
  });

  it('con un error del servidor no afirma nada', () => {
    expect(answer(502)).toEqual({ kind: 'failed', message: RESTORE_UNKNOWN, unknown: true });
  });

  it('sin permiso y los demás rechazos tienen su mensaje', () => {
    expect(answer(403)).toEqual({ kind: 'failed', message: 'No tienes permiso para editar este viaje.' });
    expect(answer(422, { detail: 'La copia ya no vale.' })).toMatchObject({ kind: 'failed', message: expect.stringContaining('La copia ya no vale.') });
    expect(answer(428)).toEqual({ kind: 'failed', message: 'No se ha podido restaurar. Inténtalo de nuevo.' });
  });
});

describe('textos', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5);

  it('la fecha de la copia, con hoy y ayer cuando se pide', () => {
    expect(savedAtText(at(31, 9).toISOString(), at(31, 20))).toBe('hoy a las 9:05');
    expect(savedAtText(at(30, 19).toISOString(), at(31, 20))).toBe('ayer a las 19:05');
    expect(savedAtText(at(29, 18).toISOString(), at(31, 20))).toBe('el 29 de diciembre a las 18:05');
    expect(savedAtText(at(31, 9).toISOString())).toBe('el 31 de diciembre a las 9:05');
  });

  it('las fotos que faltan, en singular y en plural', () => {
    expect(omittedPhotosText(1)).toBe('1 foto ya no existe y no se ha recuperado.');
    expect(omittedPhotosText(2)).toBe('2 fotos ya no existen y no se han recuperado.');
  });
});
