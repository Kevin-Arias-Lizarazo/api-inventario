// @ts-check
// /api/buscar — any authenticated user.
import { z } from 'zod';
import { BusquedaQuery, ResultadoSalida } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosBusqueda} casos
 */
export const registrarRutasBusqueda = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/buscar', acceso: 'autenticado',
    entrada: { query: BusquedaQuery }, salida: z.array(ResultadoSalida),
    handler: ({ query }) => casos.buscar(query.q),
  });
};
