// @ts-check
// /api/compras (C6: the purchase is the supplier invoice; the two /devoluciones endpoints are
// registered by the devoluciones module), /api/compras/:id/pagos and /api/pagos-compra.
// /api/facturas no longer exists. Any authenticated user; LECTOR read-only.
// DELETE voids the document (C4) and answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  CompraEntrada, CompraSalida, ComprasPagina, aComandoCompra, aSalidaCompra, aSalidaPagina,
  PagoEntrada, PagoSalida, aComandoPago, aSalidaPago,
} from './esquemas.js';

/** @typedef {import('#plataforma/http/ruta.js').Ruta} Ruta */

/**
 * @param {Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosCompras} casos
 */
export const registrarRutasCompras = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/compras', acceso: 'autenticado',
    entrada: {}, salida: z.array(CompraSalida),
    handler: () => casos.compras.listar().map(aSalidaCompra),
  });

  ruta({
    metodo: 'GET', path: '/api/compras/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: ComprasPagina,
    handler: ({ query }) => aSalidaPagina(casos.compras.paginar(consultaDesdeParams(query))),
  });

  ruta({
    metodo: 'GET', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: CompraSalida,
    handler: ({ params }) => aSalidaCompra(casos.compras.obtener(params.id)),
  });

  ruta({
    metodo: 'POST', path: '/api/compras', acceso: 'autenticado', estado: 201,
    entrada: { body: CompraEntrada }, salida: CompraSalida,
    handler: ({ body }, ctx) => aSalidaCompra(casos.compras.crear(aComandoCompra(body), ctx.auditoria)),
  });

  ruta({
    metodo: 'PUT', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: CompraEntrada }, salida: CompraSalida,
    handler: ({ params, body }, ctx) => aSalidaCompra(casos.compras.actualizar(params.id, aComandoCompra(body), ctx.auditoria)),
  });

  ruta({
    metodo: 'DELETE', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.compras.anular(params.id, ctx.auditoria),
  });

  // ---- Payments (belong to the whole purchase) ----

  ruta({
    metodo: 'POST', path: '/api/compras/:id/pagos', acceso: 'autenticado', estado: 201,
    entrada: { params: IdParams, body: PagoEntrada }, salida: PagoSalida,
    handler: ({ params, body }, ctx) => aSalidaPago(casos.pagos.crear(params.id, aComandoPago(body), ctx.auditoria)),
  });

  ruta({
    metodo: 'DELETE', path: '/api/pagos-compra/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.pagos.anular(params.id, ctx.auditoria),
  });
};
