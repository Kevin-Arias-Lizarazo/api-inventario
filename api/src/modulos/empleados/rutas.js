// @ts-check
// /api/empleados and /api/empleados/{id}/equipamiento — any authenticated user
// (Java: anyRequest().authenticated()); LECTOR read-only.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  EmpleadoEntrada, EmpleadoSalida, EmpleadosListarQuery, EmpleadosPagina, EquipamientoSalida, aComando, esVerdadero,
} from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosEmpleados} casos
 */
export const registrarRutasEmpleados = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/empleados', acceso: 'autenticado',
    entrada: { query: EmpleadosListarQuery }, salida: z.array(EmpleadoSalida),
    handler: ({ query }) => casos.listar(query.q, esVerdadero(query.contratados)),
  });

  ruta({
    metodo: 'GET', path: '/api/empleados/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: EmpleadosPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/empleados/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: EmpleadoSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'GET', path: '/api/empleados/:id/equipamiento', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: EquipamientoSalida,
    handler: ({ params }) => casos.equipamiento(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/empleados', acceso: 'autenticado', estado: 201,
    entrada: { body: EmpleadoEntrada }, salida: EmpleadoSalida,
    handler: ({ body }, ctx) => casos.crear(aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/empleados/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: EmpleadoEntrada }, salida: EmpleadoSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/empleados/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.eliminar(params.id, ctx.auditoria),
  });
};
