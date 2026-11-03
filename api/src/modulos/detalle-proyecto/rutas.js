// @ts-check
// GET /api/proyectos/:id/detalle — read-only, any authenticated user (LECTOR included).
import { IdParams } from '#plataforma/http/ruta.js';
import { DetalleQuery, DetalleSalida, aSalidaDetalle } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosDetalleProyecto} casos
 */
export const registrarRutasDetalleProyecto = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/proyectos/:id/detalle', acceso: 'autenticado',
    entrada: { params: IdParams, query: DetalleQuery }, salida: DetalleSalida,
    handler: ({ params, query }) => aSalidaDetalle(casos.obtener(params.id, query)),
  });
};
