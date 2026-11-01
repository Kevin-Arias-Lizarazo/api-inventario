// @ts-check
// /api/ordenes-compra (Java OrdenCompraControlador). Any authenticated user; LECTOR read-only.
// DELETE voids the order (C4) and answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import { OrdenCompraEntrada, OrdenCompraSalida, OrdenesCompraPagina, aComando } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosOrdenesCompra} casos
 */
export const registrarRutasOrdenesCompra = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/ordenes-compra', acceso: 'autenticado',
    entrada: {}, salida: z.array(OrdenCompraSalida),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/ordenes-compra/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: OrdenesCompraPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/ordenes-compra/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: OrdenCompraSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/ordenes-compra', acceso: 'autenticado', estado: 201,
    entrada: { body: OrdenCompraEntrada }, salida: OrdenCompraSalida,
    handler: ({ body }, ctx) => casos.crear(aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/ordenes-compra/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: OrdenCompraEntrada }, salida: OrdenCompraSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/ordenes-compra/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });
};
