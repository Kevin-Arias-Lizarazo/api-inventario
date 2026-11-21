// @ts-check
// /api/sistema/estado — ADMIN or ROOT (same audience as /api/backup). Read-only diagnostics.
import { EstadoSistemaSalida } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosSistema} casos
 */
export const registrarRutasSistema = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/sistema/estado', acceso: { roles: ['ADMIN', 'ROOT'] },
    entrada: {}, salida: EstadoSistemaSalida,
    handler: () => casos.estado(),
  });
};
