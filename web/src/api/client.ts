import createClient from 'openapi-fetch';
import type { components, paths } from '@/api/schema';

export type TripView = components['schemas']['TripView'];
export type TripGeometry = components['schemas']['TripGeometry'];

/** Rutas relativas: el mismo origen sirve la SPA y la API (en desarrollo, el proxy de Vite). */
export const api = createClient<paths>();
