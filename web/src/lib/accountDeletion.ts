/** Que lo escrito es el email de la cuenta: sin mayúsculas ni espacios de más. */
export function emailMatches(typed: string, accountEmail: string): boolean {
  return typed.trim().toLowerCase() === accountEmail.trim().toLowerCase();
}

/** El nombre del fichero que se descarga: la API lo sugiere, pero el `<a download>` lo decide aquí. */
export const EXPORT_FILENAME = 'tripmap-mis-datos.json';
