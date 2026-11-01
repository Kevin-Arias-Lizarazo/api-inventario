// @ts-check
// /api/dashboard — any authenticated user.
import { RangoQuery, ResumenSalida } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosDashboard} casos
 */
export const registrarRutasDashboard = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/dashboard', acceso: 'autenticado',
    entrada: { query: RangoQuery }, salida: ResumenSalida,
    handler: ({ query }) => casos.resumen(query.desde, query.hasta),
  });
};
