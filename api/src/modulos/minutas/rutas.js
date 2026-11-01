// @ts-check
// /api/minutas — any authenticated user (Java: anyRequest().authenticated()); LECTOR read-only.
// DELETE voids (C4) and still answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  MinutaEntrada, LoteMinutasEntrada, RecientesQuery, FiltradasQuery, ResumenQuery,
  MinutaSalida, MinutasPagina, LoteSalida, ResumenSalida, aComando, enteroDesdeQuery, idDesdeQuery,
} from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosMinutas} casos
 */
export const registrarRutasMinutas = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/minutas', acceso: 'autenticado',
    entrada: {}, salida: z.array(MinutaSalida),
    handler: () => casos.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/minutas/recientes', acceso: 'autenticado',
    entrada: { query: RecientesQuery }, salida: MinutasPagina,
    handler: ({ query }) => casos.recientes(enteroDesdeQuery(query.pagina, 0), enteroDesdeQuery(query.tamano, 30)),
  });
  ruta({
    metodo: 'GET', path: '/api/minutas/filtradas', acceso: 'autenticado',
    entrada: { query: FiltradasQuery }, salida: MinutasPagina,
    handler: ({ query }) => casos.filtradas(
      {
        fecha: query.fecha ?? null,
        empleadoId: idDesdeQuery(query.empleadoId),
        q: query.q ?? null,
        orden: query.orden == null || query.orden === '' ? 'desc' : query.orden,
      },
      enteroDesdeQuery(query.pagina, 0),
      enteroDesdeQuery(query.tamano, 30),
    ),
  });
  ruta({
    metodo: 'GET', path: '/api/minutas/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: MinutasPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/minutas/resumen-inasistencias', acceso: 'autenticado',
    entrada: { query: ResumenQuery }, salida: z.array(ResumenSalida),
    handler: ({ query }) => casos.resumenInasistencias(query.desde, query.hasta, idDesdeQuery(query.empleadoId)),
  });
  ruta({
    metodo: 'GET', path: '/api/minutas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: MinutaSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/minutas', acceso: 'autenticado', estado: 201,
    entrada: { body: MinutaEntrada }, salida: MinutaSalida,
    handler: ({ body }, ctx) => casos.crear(aComando(body), ctx.auditoria),
  });
  ruta({
    metodo: 'POST', path: '/api/minutas/lote', acceso: 'autenticado',
    entrada: { body: LoteMinutasEntrada }, salida: LoteSalida,
    handler: ({ body }, ctx) => casos.crearLote(body.map(aComando), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/minutas/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: MinutaEntrada }, salida: MinutaSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComando(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/minutas/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });
};
