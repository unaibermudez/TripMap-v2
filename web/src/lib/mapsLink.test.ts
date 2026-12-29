import { expect, it } from 'vitest';
import { mapsUrl } from '@/lib/mapsLink';

it('pone la latitud antes que la longitud', () => {
  expect(mapsUrl([-21.1295, 64.2559])).toBe('https://www.google.com/maps/search/?api=1&query=64.2559,-21.1295');
});
