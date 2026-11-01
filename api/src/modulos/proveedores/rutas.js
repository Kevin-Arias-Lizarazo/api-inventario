// @ts-check
// /api/proveedores — any authenticated user (Java: anyRequest().authenticated()); LECTOR read-only.
import { z } from 'zod';
import { IdParams, ConsultaQuery } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import { ProveedorEntrada, ProveedorSalida, ProveedoresPagina, aComando } from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosProveedores} casos
 */
export const registrarRutasProveedores = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/proveedores', acceso: 'autenticado',
    entrada: {}, salida: z.array(ProveedorSalida),
    handler: () => casos.listar(),
  });

  ruta({
    metodo: 'GET', path: '/api/proveedores/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: ProveedoresPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });

  ruta({
    metodo: 'GET', path: '/api/proveedores/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: ProveedorSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });

  ruta({
    metodo: 'POST', path: '/api/proveedores', acceso: 'autenticado', estado: 201,
    entrada: { body: ProveedorEntrada }, salida: ProveedorSalida,
    handler: ({ body }, ctx) => casos.crear(aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/proveedores/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: ProveedorEntrada }, salida: ProveedorSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComando(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/proveedores/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.eliminar(params.id, ctx.auditoria),
  });
};
