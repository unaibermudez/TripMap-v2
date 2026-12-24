import { describe, expect, it } from 'vitest';
import credits from '@/data/photo-credits.json';
import { photoCaption, type TripCredits } from './photoCredits';

const trips: TripCredits[] = credits;
const photos = trips.flatMap((trip) => trip.photos);

describe('photoCaption', () => {
  it('une la descripción, el autor y la licencia', () => {
    expect(photoCaption({ description: 'El lago al amanecer', author: 'Ana', license: 'CC BY-SA 4.0' })).toBe(
      'El lago al amanecer. Foto: Ana, CC BY-SA 4.0',
    );
  });
});

describe('photo-credits.json', () => {
  it('solo tiene licencias que permiten publicar las fotos', () => {
    const allowed = /^(CC0|Dominio público|CC BY(-SA)? \d\.\d( [a-z]{2,3})?)$/;
    expect(photos.filter((photo) => !allowed.test(photo.license)).map((photo) => photo.title)).toEqual([]);
  });

  it('tiene autor, enlace al original y licencia en cada foto', () => {
    for (const photo of photos) {
      expect(photo.author, photo.title).not.toBe('');
      expect(photo.source, photo.title).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      if (photo.license.startsWith('CC')) expect(photo.licenseUrl, photo.title).toMatch(/^https:\/\/creativecommons\.org\//);
    }
  });

  it('no repite ninguna foto y su pie cabe en el límite de la API', () => {
    expect(new Set(photos.map((photo) => photo.id)).size).toBe(photos.length);
    for (const photo of photos) expect(photoCaption(photo).length, photo.title).toBeLessThanOrEqual(500);
  });
});
