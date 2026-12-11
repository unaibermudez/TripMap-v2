/**
 * Prefija una ruta absoluta del sitio con la base del despliegue y deja las
 * URLs absolutas (`http`, `https`) tal cual: las fotos pueden venir del
 * propio sitio o, más adelante, de una URL firmada de S3.
 *
 * La SPA cuelga de `/`, pero la base se respeta por si vuelve a desplegarse
 * bajo un prefijo.
 */
export function withBase(path: string): string {
  if (/^https?:\/\//.test(path)) return path;

  if (!path.startsWith('/')) {
    throw new Error(`"${path}" no es una ruta absoluta del sitio ni una URL: tiene que empezar por "/".`);
  }

  // La base llega con barra final o sin ella según cómo esté escrita en la
  // configuración, y la ruta ya trae la suya.
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}${path}`;
}
