// @ts-check
// /api/asignaciones-herramientas, /api/asignaciones-materiales, /api/asignaciones-consumibles
// and /api/escaneos (simple blocks, lots, express) — any authenticated user (Java:
// anyRequest().authenticated()); LECTOR read-only. DELETE voids the assignment (C4) and still
// answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  AsignacionHerramientaEntrada, AsignacionMaterialEntrada, AsignacionConsumibleEntrada,
  BloquesEntrada, LotesEntrada, IncrementoEntrada, CreacionExpressEntrada,
  AsignacionHerramientaSalida, AsignacionMaterialSalida, AsignacionConsumibleSalida,
  AsignacionesHerramientasPagina, AsignacionesMaterialesPagina, AsignacionesConsumiblesPagina,
  ResultadoBloqueSalida, ResultadoLoteSalida, ResultadoExpressSalida,
  aComandoHerramienta, aComandoMaterial, aComandoConsumible, aBloques, aLotes, aCreacionExpress,
} from './esquemas.js';

/** @typedef {import('#plataforma/http/ruta.js').Ruta} Ruta */
/** @typedef {import('./casos-de-uso.js').CasosAsignaciones} CasosAsignaciones */
/** @typedef {import('#nucleo/puertos.js').ContextoAuditoria} ContextoAuditoria */

/**
 * The Java controller shape shared by the three assignment resources.
 * @template C
 * @param {Ruta} ruta
 * @param {string} base
 * @param {{
 *   listar: () => unknown, paginar: (c: import('#nucleo/paginacion.js').ConsultaPaginada) => unknown,
 *   obtener: (id: number) => unknown,
 *   crear: (cmd: C, ctx: ContextoAuditoria) => unknown,
 *   actualizar: (id: number, cmd: C, ctx: ContextoAuditoria) => unknown,
 *   anular: (id: number, ctx: ContextoAuditoria) => void,
 * }} casos
 * @param {{ entrada: z.ZodType, salida: z.ZodType, pagina: z.ZodType, aComando: (dto: any) => C }} esquemas
 */
const registrarAsignaciones = (ruta, base, casos, esquemas) => {
  ruta({
    metodo: 'GET', path: base, acceso: 'autenticado',
    entrada: {}, salida: z.array(esquemas.salida),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'GET', path: `${base}/paginado`, acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: esquemas.pagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: esquemas.salida,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: base, acceso: 'autenticado', estado: 201,
    entrada: { body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ body }, ctx) => casos.crear(esquemas.aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams, body: esquemas.entrada }, salida: esquemas.salida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, esquemas.aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: `${base}/:id`, acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });
};

/**
 * @param {Ruta} ruta
 * @param {CasosAsignaciones} casos
 */
export const registrarRutasAsignaciones = (ruta, casos) => {
  registrarAsignaciones(ruta, '/api/asignaciones-herramientas', casos.herramientas, {
    entrada: AsignacionHerramientaEntrada, salida: AsignacionHerramientaSalida, pagina: AsignacionesHerramientasPagina, aComando: aComandoHerramienta,
  });
  registrarAsignaciones(ruta, '/api/asignaciones-materiales', casos.materiales, {
    entrada: AsignacionMaterialEntrada, salida: AsignacionMaterialSalida, pagina: AsignacionesMaterialesPagina, aComando: aComandoMaterial,
  });
  registrarAsignaciones(ruta, '/api/asignaciones-consumibles', casos.consumibles, {
    entrada: AsignacionConsumibleEntrada, salida: AsignacionConsumibleSalida, pagina: AsignacionesConsumiblesPagina, aComando: aComandoConsumible,
  });

  // ---- Scans (Java answers 200 with per-block / per-lot results) ----
  ruta({
    metodo: 'POST', path: '/api/escaneos', acceso: 'autenticado',
    entrada: { body: BloquesEntrada }, salida: z.array(ResultadoBloqueSalida),
    handler: ({ body }, ctx) => casos.escaneos.procesarBloques(aBloques(body), ctx.auditoria),
  });

  ruta({
    metodo: 'POST', path: '/api/escaneos/lote', acceso: 'autenticado',
    entrada: { body: LotesEntrada }, salida: z.array(ResultadoLoteSalida),
    handler: ({ body }, ctx) => casos.escaneos.procesarLotes(aLotes(body), ctx.auditoria),
  });

  ruta({
    metodo: 'POST', path: '/api/escaneos/incrementar-stock', acceso: 'autenticado',
    entrada: { body: IncrementoEntrada }, salida: ResultadoExpressSalida,
    handler: ({ body }, ctx) => casos.escaneos.incrementarStock({ codigo: body.codigo ?? null, cantidad: body.cantidad }, ctx.auditoria),
  });

  ruta({
    metodo: 'POST', path: '/api/escaneos/items', acceso: 'autenticado',
    entrada: { body: CreacionExpressEntrada }, salida: ResultadoExpressSalida,
    handler: ({ body }, ctx) => casos.escaneos.crearItem(aCreacionExpress(body), ctx.auditoria),
  });
};
