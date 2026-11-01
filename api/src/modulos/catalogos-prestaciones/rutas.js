// @ts-check
// /api/tipos-contrato, /api/prestaciones, /api/matriz-prestaciones, /api/parametros-legales.
// Java SeguridadConfig: GET for any authenticated user; POST/PUT/DELETE only ADMIN.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  TipoContratoEntrada, PrestacionEntrada, RelacionEntrada, ParametroEntrada, MatrizQuery, TipoContratoIdParams,
  TipoContratoSalida, PrestacionSalida, RelacionSalida, ParametroSalida, TiposContratoPagina, PrestacionesPagina,
  aComandoTipo, aComandoPrestacion, aComandoRelacion, aComandoParametro, idDesdeQuery,
} from './esquemas.js';

/** @type {import('#plataforma/http/ruta.js').Acceso} */
const SOLO_ADMIN = { roles: ['ADMIN'] };

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosCatalogos} casos
 */
export const registrarRutasCatalogos = (ruta, casos) => {
  // ---- Contract types ----
  ruta({
    metodo: 'GET', path: '/api/tipos-contrato', acceso: 'autenticado',
    entrada: {}, salida: z.array(TipoContratoSalida),
    handler: () => casos.tipos.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/tipos-contrato/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: TiposContratoPagina,
    handler: ({ query }) => casos.tipos.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/tipos-contrato/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: TipoContratoSalida,
    handler: ({ params }) => casos.tipos.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/tipos-contrato', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: TipoContratoEntrada }, salida: TipoContratoSalida,
    handler: ({ body }, ctx) => casos.tipos.crear(aComandoTipo(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/tipos-contrato/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: TipoContratoEntrada }, salida: TipoContratoSalida,
    handler: ({ params, body }, ctx) => casos.tipos.actualizar(params.id, aComandoTipo(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/tipos-contrato/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.tipos.eliminar(params.id, ctx.auditoria),
  });

  // ---- Benefits ----
  ruta({
    metodo: 'GET', path: '/api/prestaciones', acceso: 'autenticado',
    entrada: {}, salida: z.array(PrestacionSalida),
    handler: () => casos.prestaciones.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/prestaciones/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: PrestacionesPagina,
    handler: ({ query }) => casos.prestaciones.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/prestaciones/tipo/:tipoContratoId', acceso: 'autenticado',
    entrada: { params: TipoContratoIdParams }, salida: z.array(PrestacionSalida),
    handler: ({ params }) => casos.prestaciones.listarPorTipoContrato(params.tipoContratoId),
  });
  ruta({
    metodo: 'GET', path: '/api/prestaciones/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: PrestacionSalida,
    handler: ({ params }) => casos.prestaciones.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/prestaciones', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: PrestacionEntrada }, salida: PrestacionSalida,
    handler: ({ body }, ctx) => casos.prestaciones.crear(aComandoPrestacion(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/prestaciones/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: PrestacionEntrada }, salida: PrestacionSalida,
    handler: ({ params, body }, ctx) => casos.prestaciones.actualizar(params.id, aComandoPrestacion(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/prestaciones/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.prestaciones.eliminar(params.id, ctx.auditoria),
  });

  // ---- Matrix ----
  ruta({
    metodo: 'GET', path: '/api/matriz-prestaciones', acceso: 'autenticado',
    entrada: { query: MatrizQuery }, salida: z.array(RelacionSalida),
    handler: ({ query }) => casos.matriz.listar(idDesdeQuery(query.tipoContratoId)),
  });
  ruta({
    metodo: 'POST', path: '/api/matriz-prestaciones', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: RelacionEntrada }, salida: RelacionSalida,
    handler: ({ body }, ctx) => casos.matriz.crear(aComandoRelacion(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/matriz-prestaciones/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: RelacionEntrada }, salida: RelacionSalida,
    handler: ({ params, body }, ctx) => casos.matriz.actualizar(params.id, aComandoRelacion(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/matriz-prestaciones/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.matriz.eliminar(params.id, ctx.auditoria),
  });

  // ---- Legal parameters ----
  ruta({
    metodo: 'GET', path: '/api/parametros-legales', acceso: 'autenticado',
    entrada: {}, salida: z.array(ParametroSalida),
    handler: () => casos.parametros.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/parametros-legales/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: ParametroSalida,
    handler: ({ params }) => casos.parametros.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/parametros-legales', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: ParametroEntrada }, salida: ParametroSalida,
    handler: ({ body }, ctx) => casos.parametros.crear(aComandoParametro(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/parametros-legales/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: ParametroEntrada }, salida: ParametroSalida,
    handler: ({ params, body }, ctx) => casos.parametros.actualizar(params.id, aComandoParametro(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/parametros-legales/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.parametros.eliminar(params.id, ctx.auditoria),
  });
};
