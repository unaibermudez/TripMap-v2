import { z } from 'zod';

// La CSP de producción no deja evaluar código. Zod lo prueba con `new Function` al crear el primer
// esquema de objeto y, aunque capture el error, el aviso queda en la consola. Se importa de aquí para
// que el ajuste llegue antes que cualquier esquema.
z.config({ jitless: true });

export { z };
