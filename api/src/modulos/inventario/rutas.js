// @ts-check
// /api/herramientas, /api/materiales, /api/consumibles, /api/epp, /api/movimientos-*,
// /api/ajustes and /api/alertas — any authenticated user (Java: anyRequest().authenticated());
// LECTOR read-only. DELETE of movements and adjustments voids them (C4) and still answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  HerramientaEntrada, MaterialEntrada, ConsumibleEntrada, EppEntrada,
  MovimientoHerramientaEntrada, MovimientoMaterialEntrada, MovimientoConsumibleEntrada, MovimientoEppEntrada,
  AjusteEntrada, VencimientoQuery, diasDesdeQuery,
  HerramientaSalida, MaterialSalida, ConsumibleSalida, EppSalida,
  HerramientaConCostoSalida, MaterialConCostoSalida, ConsumibleConCostoSalida, EppConCostoSalida,
  MovimientoHerramientaSalida, MovimientoMaterialSalida, MovimientoConsumibleSalida, MovimientoEppSalida,
  HerramientasPagina, MaterialesPagina, ConsumiblesPagina, EppPagina, AsignacionesHerramientaPagina,
  AjusteSalida, AlertaReposicionSalida, AlertaVencimientoSalida,
  aComandoHerramienta, aComandoProducto, aComandoMovimiento, aComandoAjuste,
} from './esquemas.js';

/** @typedef {import('#plataforma/http/ruta.js').Ruta} Ruta */
/** @typedef {import('./casos-de-uso.js').CasosInventario} CasosInventario */

/**
 * Catalog CRUD shared by materiales, consumibles and epp (same Java controller shape).
 * @param {Ruta} ruta
 * @param {string} base
 * @param {{
 *   listar: () => unknown, paginar: (c: import('#nucleo/paginacion.js').ConsultaPaginada) => unknown,
 *   obtener: (id: number) => unknown,
 *   crear: (cmd: import('./dominio.js').ComandoProducto, ctx: import('#nucleo/puertos.js').ContextoAuditoria) => unknown,
 *   actualizar: (id: number, cmd: import('./dominio.js').ComandoProducto, ctx: import('#nucleo/puertos.js').ContextoAuditoria) => unknown,
 *   eliminar: (id: number, ctx: import('#nucleo/puertos.js').ContextoAuditoria) => void,
 * }} casos
 * @param {{ entrada: z.ZodType, salida: z.ZodType, lectura: z.ZodType, pagina: z.ZodType }} esquemas
 *   lectura: GET responses (salida + weighted average cost)
 */
const registrarCatalogo = (ruta, base, casos, esquemas) => {
  ruta({
    metodo: 'GET', path: base, acceso: 'autenticado',
    entrada: {}, salida: z.array(esquemas.lectura),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'GET', path: `${base}/paginado`, acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: esquemas.pagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: esquemas.lectura,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: base, acceso: 'autenticado', estado: 201,
    entrada: { body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ body }, ctx) => casos.crear(aComandoProducto(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams, body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComandoProducto(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.eliminar(params.id, ctx.auditoria),
  });
};

/**
 * Movement endpoints of one product kind: /<base>/{id}/movimientos[/paginado] and /api/movimientos-<x>.
 * @param {Ruta} ruta
 * @param {string} base product route, e.g. /api/materiales
 * @param {string} baseMovimientos e.g. /api/movimientos-materiales
 * @param {CasosInventario['movimientos']['MATERIAL']} casos same shape for the four kinds
 * @param {{ entrada: z.ZodType, salida: z.ZodType }} esquemas
 */
const registrarMovimientos = (ruta, base, baseMovimientos, casos, esquemas) => {
  const pagina = z.object({
    contenido: z.array(esquemas.salida),
    pagina: z.number().int(),
    tamano: z.number().int(),
    total: z.number().int(),
    totalPaginas: z.number().int(),
  });

  ruta({
    metodo: 'GET', path: `${base}/:id/movimientos`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: z.array(esquemas.salida),
    handler: ({ params }) => casos.listarDeProducto(params.id),
  });

  ruta({
    metodo: 'GET', path: `${base}/:id/movimientos/paginado`, acceso: 'autenticado',
    entrada: { params: IdParams, query: ConsultaQuery }, salida: pagina,
    handler: ({ params, query }) => casos.paginarDeProducto(params.id, consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'POST', path: `${base}/:id/movimientos`, acceso: 'autenticado', estado: 201,
    entrada: { params: IdParams, body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ params, body }, ctx) => casos.registrar(params.id, aComandoMovimiento(body), ctx.auditoria),
  });

  ruta({
    metodo: 'GET', path: baseMovimientos, acceso: 'autenticado',
    entrada: {}, salida: z.array(esquemas.salida),
    handler: () => casos.listarTodos(),
  });

  ruta({
    metodo: 'GET', path: `${baseMovimientos}/paginado`, acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: pagina,
    handler: ({ query }) => casos.paginarTodos(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'PUT', path: `${baseMovimientos}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams, body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComandoMovimiento(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: `${baseMovimientos}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });
};

/**
 * @param {Ruta} ruta
 * @param {CasosInventario} casos
 */
export const registrarRutasInventario = (ruta, casos) => {
  // ---- Tools (extra state endpoints and assignments page) ----
  const h = casos.herramientas;

  ruta({
    metodo: 'GET', path: '/api/herramientas', acceso: 'autenticado',
    entrada: {}, salida: z.array(HerramientaConCostoSalida),
    handler: () => h.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/herramientas/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: HerramientasPagina,
    handler: ({ query }) => h.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/herramientas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: HerramientaConCostoSalida,
    handler: ({ params }) => h.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/herramientas', acceso: 'autenticado', estado: 201,
    entrada: { body: HerramientaEntrada }, salida: HerramientaSalida,
    handler: ({ body }, ctx) => h.crear(aComandoHerramienta(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/herramientas/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: HerramientaEntrada }, salida: HerramientaSalida,
    handler: ({ params, body }, ctx) => h.actualizar(params.id, aComandoHerramienta(body), ctx.auditoria),
  });

  for (const operacion of /** @type {const} */ (['danada', 'reparar', 'desechar-danada', 'perdida'])) {
    ruta({
      metodo: 'POST', path: `/api/herramientas/:id/${operacion}`, acceso: 'autenticado',
      entrada: { params: IdParams }, salida: HerramientaSalida,
      handler: ({ params }, ctx) => h.cambiarEstado(params.id, operacion, ctx.auditoria),
    });
  }

  ruta({
    metodo: 'DELETE', path: '/api/herramientas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => h.eliminar(params.id, ctx.auditoria),
  });

  ruta({
    metodo: 'GET', path: '/api/herramientas/:id/asignaciones', acceso: 'autenticado',
    entrada: { params: IdParams, query: ConsultaQuery }, salida: AsignacionesHerramientaPagina,
    handler: ({ params, query }) => h.asignaciones(params.id, consultaDesdeParams(query)),
  });

  // ---- Materials, consumables, PPE ----
  registrarCatalogo(ruta, '/api/materiales', casos.materiales,
    { entrada: MaterialEntrada, salida: MaterialSalida, lectura: MaterialConCostoSalida, pagina: MaterialesPagina });
  registrarCatalogo(ruta, '/api/consumibles', casos.consumibles,
    { entrada: ConsumibleEntrada, salida: ConsumibleSalida, lectura: ConsumibleConCostoSalida, pagina: ConsumiblesPagina });
  registrarCatalogo(ruta, '/api/epp', casos.epp, { entrada: EppEntrada, salida: EppSalida, lectura: EppConCostoSalida, pagina: EppPagina });

  // ---- Movements ----
  registrarMovimientos(ruta, '/api/herramientas', '/api/movimientos-herramientas', casos.movimientos.HERRAMIENTA,
    { entrada: MovimientoHerramientaEntrada, salida: MovimientoHerramientaSalida });
  registrarMovimientos(ruta, '/api/materiales', '/api/movimientos-materiales', casos.movimientos.MATERIAL,
    { entrada: MovimientoMaterialEntrada, salida: MovimientoMaterialSalida });
  registrarMovimientos(ruta, '/api/consumibles', '/api/movimientos-consumibles', casos.movimientos.CONSUMIBLE,
    { entrada: MovimientoConsumibleEntrada, salida: MovimientoConsumibleSalida });
  registrarMovimientos(ruta, '/api/epp', '/api/movimientos-epp', casos.movimientos.EPP,
    { entrada: MovimientoEppEntrada, salida: MovimientoEppSalida });

  // ---- Adjustments (Java: no GET by id, no PUT) ----
  ruta({
    metodo: 'GET', path: '/api/ajustes', acceso: 'autenticado',
    entrada: {}, salida: z.array(AjusteSalida),
    handler: () => casos.ajustes.listar(),
  });

  ruta({
    metodo: 'POST', path: '/api/ajustes', acceso: 'autenticado', estado: 201,
    entrada: { body: AjusteEntrada }, salida: AjusteSalida,
    handler: ({ body }, ctx) => casos.ajustes.crear(aComandoAjuste(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/ajustes/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.ajustes.anular(params.id, ctx.auditoria),
  });

  // ---- Alerts ----
  ruta({
    metodo: 'GET', path: '/api/alertas/reposicion', acceso: 'autenticado',
    entrada: {}, salida: z.array(AlertaReposicionSalida),
    handler: () => casos.alertas.reposicion(),
  });

  ruta({
    metodo: 'GET', path: '/api/alertas/epp-vencimiento', acceso: 'autenticado',
    entrada: { query: VencimientoQuery }, salida: z.array(AlertaVencimientoSalida),
    handler: ({ query }) => casos.alertas.vencimientoEpp(diasDesdeQuery(query.dias)),
  });
};
