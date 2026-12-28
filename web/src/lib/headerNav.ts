export type HeaderSection = 'mis-viajes';

/** Qué entrada de la navegación principal corresponde a la ruta: la portada no lleva esta cabecera y las demás páginas, ninguna. */
export function currentSection(pathname: string): HeaderSection | null {
  if (pathname === '/mis-viajes' || pathname.startsWith('/mis-viajes/')) return 'mis-viajes';
  return null;
}

/** La letra del botón de cuenta: la primera del email, en mayúscula. */
export function avatarInitial(email: string): string {
  const first = Array.from(email.trim())[0];
  return first === undefined ? '?' : first.toLocaleUpperCase('es');
}
