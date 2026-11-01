// @ts-check
// /api/compras (Java CompraControlador, except the two /devoluciones endpoints that the
// devoluciones module registers), /api/facturas (+ /pagos, Java FacturaControlador) and
// /api/pagos-factura (Java PagoFacturaControlador). Any authenticated user; LECTOR read-only.
// DELETE voids the document (C4) and answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  CompraEntrada, CompraSalida, ComprasPagina, aComandoCompra,
  FacturaEntrada, FacturaSalida, FacturasPagina, aComandoFactura,
  PagoEntrada, PagoSalida, aComandoPago,
} from './esquemas.js';

/** @typedef {import('#plataforma/http/ruta.js').Ruta} Ruta */

/**
 * @param {Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosCompras} casos
 */
export const registrarRutasCompras = (ruta, casos) => {
  // ---- Purchases ----

  ruta({
    metodo: 'GET', path: '/api/compras', acceso: 'autenticado',
    entrada: {}, salida: z.array(CompraSalida),
    handler: () => casos.compras.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/compras/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: ComprasPagina,
    handler: ({ query }) => casos.compras.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: CompraSalida,
    handler: ({ params }) => casos.compras.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/compras', acceso: 'autenticado', estado: 201,
    entrada: { body: CompraEntrada }, salida: CompraSalida,
    handler: ({ body }, ctx) => casos.compras.crear(aComandoCompra(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: CompraEntrada }, salida: CompraSalida,
    handler: ({ params, body }, ctx) => casos.compras.actualizar(params.id, aComandoCompra(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/compras/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.compras.anular(params.id, ctx.auditoria),
  });

  // ---- Invoices ----

  ruta({
    metodo: 'GET', path: '/api/facturas', acceso: 'autenticado',
    entrada: {}, salida: z.array(FacturaSalida),
    handler: () => casos.facturas.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/facturas/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: FacturasPagina,
    handler: ({ query }) => casos.facturas.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/facturas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: FacturaSalida,
    handler: ({ params }) => casos.facturas.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/facturas', acceso: 'autenticado', estado: 201,
    entrada: { body: FacturaEntrada }, salida: FacturaSalida,
    handler: ({ body }, ctx) => casos.facturas.crear(aComandoFactura(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/facturas/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: FacturaEntrada }, salida: FacturaSalida,
    handler: ({ params, body }, ctx) => casos.facturas.actualizar(params.id, aComandoFactura(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/facturas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.facturas.anular(params.id, ctx.auditoria),
  });

  // ---- Invoice payments ----

  ruta({
    metodo: 'GET', path: '/api/facturas/:id/pagos', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: z.array(PagoSalida),
    handler: ({ params }) => casos.pagos.listarPorFactura(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/facturas/:id/pagos', acceso: 'autenticado', estado: 201,
    entrada: { params: IdParams, body: PagoEntrada }, salida: PagoSalida,
    handler: ({ params, body }, ctx) => casos.pagos.crear(params.id, aComandoPago(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/pagos-factura/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.pagos.anular(params.id, ctx.auditoria),
  });
};
