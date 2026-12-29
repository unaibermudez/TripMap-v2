import { expect, it } from 'vitest';
import { directionsUrl } from '@/lib/directions';

it('pone la latitud antes que la longitud', () => {
  expect(directionsUrl([-21.1295, 64.2559])).toBe('https://www.google.com/maps/dir/?api=1&destination=64.2559,-21.1295');
});
