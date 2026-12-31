import { z } from '@/lib/zod';

const violationSchema = z.object({ pointer: z.string(), message: z.string().nullish(), code: z.string().nullish() });

const problemSchema = z.object({
  type: z.string().optional(),
  title: z.string().optional(),
  detail: z.string().optional(),
  status: z.number().optional(),
  errors: z.array(violationSchema).optional(),
  // El contrato lo describe bajo `properties`; en la práctica el servidor lo aplana.
  properties: z.object({ errors: z.array(violationSchema).optional() }).optional(),
});

export interface Problem {
  title: string | undefined;
  detail: string | undefined;
  /** Mensaje por campo: `/email` pasa a `email`. Solo el primero de cada campo. */
  fields: Record<string, string>;
}

/** Lee un ProblemDetail (RFC 9457) de lo que devuelva la API; tolera cualquier cuerpo. */
export function parseProblem(body: unknown): Problem {
  const parsed = problemSchema.safeParse(body);
  if (!parsed.success) return { title: undefined, detail: undefined, fields: {} };
  const { title, detail, errors, properties } = parsed.data;
  const fields: Record<string, string> = {};
  for (const violation of errors ?? properties?.errors ?? []) {
    const field = violation.pointer.replace(/^\//, '').split('/')[0] ?? '';
    if (field !== '' && !(field in fields)) fields[field] = violation.message ?? 'No es válido.';
  }
  return { title, detail, fields };
}

export interface Violation {
  pointer: string;
  message: string;
}

/** Todos los errores de un problema con su JSON Pointer completo, en el orden en que llegan. */
export function problemViolations(body: unknown): Violation[] {
  const parsed = problemSchema.safeParse(body);
  if (!parsed.success) return [];
  const { errors, properties } = parsed.data;
  return (errors ?? properties?.errors ?? []).map(({ pointer, message }) => ({ pointer, message: message ?? 'No es válido.' }));
}

/** El `code` de cada error con su puntero, para elegir el texto sin mirar el del servidor. */
export function problemCodes(body: unknown): { pointer: string; code: string }[] {
  const parsed = problemSchema.safeParse(body);
  if (!parsed.success) return [];
  const { errors, properties } = parsed.data;
  return (errors ?? properties?.errors ?? []).map(({ pointer, code }) => ({ pointer, code: code ?? '' }));
}

/** El `type` de un problema (en TripMap, `urn:tripmap:problem:<código>`), o `undefined`. */
export function problemType(body: unknown): string | undefined {
  const parsed = problemSchema.safeParse(body);
  return parsed.success ? parsed.data.type : undefined;
}

const tripQuotaSchema = z.object({ type: z.literal('urn:tripmap:problem:quota-exceeded'), resource: z.literal('trips') });

/** ¿Es el 409 de haber llegado al límite de viajes? (Hay otros límites, el de fotos entre ellos.) */
export const isTripLimit = (body: unknown): boolean => tripQuotaSchema.safeParse(body).success;

/** Texto para mostrar de un problema: el detalle si lo hay, el título si no, y si no, `fallback`. */
export function problemMessage(problem: Problem, fallback: string): string {
  return problem.detail ?? problem.title ?? fallback;
}

const OAUTH_ERRORS: Record<string, string> = {
  'registration-closed': 'El registro está cerrado por ahora.',
  'email-not-verified': 'Tu correo de Google no está verificado.',
  'account-disabled': 'Esta cuenta está desactivada.',
  'oauth-failed': 'No se ha podido entrar con Google. Inténtalo de nuevo.',
  'account-conflict': 'Este correo ya está vinculado a otra cuenta de Google.',
};

/** Mensaje de un código `?error=` de `/login`; `null` si no es uno conocido. */
export function oauthErrorMessage(code: string | null): string | null {
  return code === null ? null : (OAUTH_ERRORS[code] ?? null);
}

/**
 * Solo rutas internas: evita que `?next=` mande a otro sitio. Fuera las barras invertidas y los
 * caracteres de control (el navegador los quita o los toma por `/`) y lo que acabe en `//`.
 */
export function safeNext(next: string | null): string {
  const fallback = '/mis-viajes';
  if (next === null || !next.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(next)) return fallback;
  const base = 'https://tripmap.invalid';
  const url = new URL(next, base);
  return url.origin === base && !url.pathname.startsWith('//') ? next : fallback;
}
