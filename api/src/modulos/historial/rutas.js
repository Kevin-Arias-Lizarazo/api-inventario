// @ts-check
// /api/historial-asignaciones — read-only, any authenticated user (LECTOR included).
import { ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import { HistorialPagina } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosHistorial} casos
 */
export const registrarRutasHistorial = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/historial-asignaciones', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: HistorialPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });
};
