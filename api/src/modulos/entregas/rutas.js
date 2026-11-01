// @ts-check
// /api/entregas-epp and /api/entregas-ropa — any authenticated user (Java:
// anyRequest().authenticated()); LECTOR read-only. DELETE voids (C4) and still answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  EntregaEppEntrada, EntregaRopaEntrada, FiltradasEppQuery,
  EntregaEppSalida, EntregaRopaSalida, EntregasEppPagina, EntregasRopaPagina,
  aComandoEpp, aComandoRopa, enteroDesdeQuery, idDesdeQuery,
} from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosEntregas} casos
 */
export const registrarRutasEntregas = (ruta, casos) => {
  // ---- PPE deliveries ----
  ruta({
    metodo: 'GET', path: '/api/entregas-epp', acceso: 'autenticado',
    entrada: {}, salida: z.array(EntregaEppSalida),
    handler: () => casos.epp.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/entregas-epp/filtradas', acceso: 'autenticado',
    entrada: { query: FiltradasEppQuery }, salida: EntregasEppPagina,
    handler: ({ query }) => casos.epp.filtradas(
      {
        fecha: query.fecha ?? null,
        empleadoId: idDesdeQuery(query.empleadoId),
        eppId: idDesdeQuery(query.eppId),
        orden: query.orden == null || query.orden === '' ? 'desc' : query.orden,
      },
      enteroDesdeQuery(query.pagina, 0),
      enteroDesdeQuery(query.tamano, 30),
    ),
  });
  ruta({
    metodo: 'GET', path: '/api/entregas-epp/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: EntregasEppPagina,
    handler: ({ query }) => casos.epp.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/entregas-epp/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: EntregaEppSalida,
    handler: ({ params }) => casos.epp.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/entregas-epp', acceso: 'autenticado', estado: 201,
    entrada: { body: EntregaEppEntrada }, salida: EntregaEppSalida,
    handler: ({ body }, ctx) => casos.epp.crear(aComandoEpp(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/entregas-epp/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: EntregaEppEntrada }, salida: EntregaEppSalida,
    handler: ({ params, body }, ctx) => casos.epp.actualizar(params.id, aComandoEpp(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/entregas-epp/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.epp.anular(params.id, ctx.auditoria),
  });

  // ---- Clothing deliveries ----
  ruta({
    metodo: 'GET', path: '/api/entregas-ropa', acceso: 'autenticado',
    entrada: {}, salida: z.array(EntregaRopaSalida),
    handler: () => casos.ropa.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/entregas-ropa/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: EntregasRopaPagina,
    handler: ({ query }) => casos.ropa.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/entregas-ropa/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: EntregaRopaSalida,
    handler: ({ params }) => casos.ropa.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/entregas-ropa', acceso: 'autenticado', estado: 201,
    entrada: { body: EntregaRopaEntrada }, salida: EntregaRopaSalida,
    handler: ({ body }, ctx) => casos.ropa.crear(aComandoRopa(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/entregas-ropa/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: EntregaRopaEntrada }, salida: EntregaRopaSalida,
    handler: ({ params, body }, ctx) => casos.ropa.actualizar(params.id, aComandoRopa(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/entregas-ropa/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.ropa.anular(params.id, ctx.auditoria),
  });
};
