// @ts-check
// /api/devoluciones (Java DevolucionControlador) and /api/compras/{id}/devoluciones (the two
// return endpoints of Java CompraControlador; the compras module must not register them again).
// Any authenticated user; LECTOR read-only. DELETE voids the return (C4) and answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import { DevolucionEntrada, DevolucionSalida, DevolucionesPagina, aComandoDevolucion } from './esquemas.js';

/** @typedef {import('#plataforma/http/ruta.js').Ruta} Ruta */

/**
 * @param {Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosDevoluciones} casos
 */
export const registrarRutasDevoluciones = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/devoluciones', acceso: 'autenticado',
    entrada: {}, salida: z.array(DevolucionSalida),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/devoluciones/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: DevolucionesPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'DELETE', path: '/api/devoluciones/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });

  ruta({
    metodo: 'GET', path: '/api/compras/:id/devoluciones', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: z.array(DevolucionSalida),
    handler: ({ params }) => casos.listarPorCompra(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/compras/:id/devoluciones', acceso: 'autenticado', estado: 201,
    entrada: { params: IdParams, body: DevolucionEntrada }, salida: DevolucionSalida,
    handler: ({ params, body }, ctx) => casos.crear(params.id, aComandoDevolucion(body), ctx.auditoria),
  });
};
