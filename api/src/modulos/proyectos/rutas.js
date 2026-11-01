// @ts-check
// /api/proyectos — any authenticated user (Java: anyRequest().authenticated()); LECTOR read-only.
import { z } from 'zod';
import { IdParams, ConsultaQuery, SinCuerpo } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import { ProyectoEntrada, ProyectoSalida, ProyectosListarQuery, ProyectosPagina, aComando } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosProyectos} casos
 */
export const registrarRutasProyectos = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/proyectos', acceso: 'autenticado',
    entrada: { query: ProyectosListarQuery }, salida: z.array(ProyectoSalida),
    handler: ({ query }) => casos.listar(query.estado),
  });

  ruta({
    metodo: 'GET', path: '/api/proyectos/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: ProyectosPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/proyectos/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: ProyectoSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/proyectos', acceso: 'autenticado', estado: 201,
    entrada: { body: ProyectoEntrada }, salida: ProyectoSalida,
    handler: ({ body }, ctx) => casos.crear(aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/proyectos/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: ProyectoEntrada }, salida: ProyectoSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'POST', path: '/api/proyectos/:id/finalizar', acceso: 'autenticado',
    entrada: { params: IdParams, body: SinCuerpo }, salida: ProyectoSalida,
    handler: ({ params }, ctx) => casos.finalizar(params.id, ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/proyectos/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.eliminar(params.id, ctx.auditoria),
  });
};
