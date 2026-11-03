// @ts-check
// /api/categorias-gasto (read: any authenticated user; writes: ADMIN; DELETE deactivates) and
// /api/gastos-proyecto (writes: ADMIN, SUPERVISOR, USUARIO; DELETE voids, C4, answers 204),
// plus GET /api/proyectos/:id/gastos. LECTOR read-only.
import { z } from 'zod';
import { IdParams } from '#plataforma/http/ruta.js';
import {
  CategoriaEntrada, CategoriaSalida, GastoEntrada, GastoSalida,
  aComandoCategoria, aComandoGasto, aSalidaGasto,
} from './esquemas.js';

/** @type {{ roles: import('#plataforma/http/ruta.js').Nivel[] }} */
const SOLO_ADMIN = { roles: ['ADMIN'] };
/** @type {{ roles: import('#plataforma/http/ruta.js').Nivel[] }} */
const OPERADORES = { roles: ['ADMIN', 'SUPERVISOR', 'USUARIO'] };

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosGastosProyecto} casos
 */
export const registrarRutasGastosProyecto = (ruta, casos) => {
  // ---- Categories ----
  ruta({
    metodo: 'GET', path: '/api/categorias-gasto', acceso: 'autenticado',
    entrada: {}, salida: z.array(CategoriaSalida),
    handler: () => casos.categorias.listar(),
  });

  ruta({
    metodo: 'POST', path: '/api/categorias-gasto', acceso: SOLO_ADMIN, estado: 201,
    entrada: { body: CategoriaEntrada }, salida: CategoriaSalida,
    handler: ({ body }, ctx) => casos.categorias.crear(aComandoCategoria(body), ctx.auditoria),
  });

  ruta({
    metodo: 'PUT', path: '/api/categorias-gasto/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams, body: CategoriaEntrada }, salida: CategoriaSalida,
    handler: ({ params, body }, ctx) => casos.categorias.actualizar(params.id, aComandoCategoria(body), ctx.auditoria),
  });

  ruta({
    metodo: 'DELETE', path: '/api/categorias-gasto/:id', acceso: SOLO_ADMIN,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.categorias.desactivar(params.id, ctx.auditoria),
  });

  // ---- Expenses ----
  ruta({
    metodo: 'GET', path: '/api/proyectos/:id/gastos', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: z.array(GastoSalida),
    handler: ({ params }) => casos.gastos.porProyecto(params.id).map(aSalidaGasto),
  });

  ruta({
    metodo: 'POST', path: '/api/gastos-proyecto', acceso: OPERADORES, estado: 201,
    entrada: { body: GastoEntrada }, salida: GastoSalida,
    handler: ({ body }, ctx) => aSalidaGasto(casos.gastos.crear(aComandoGasto(body), ctx.auditoria)),
  });

  ruta({
    metodo: 'PUT', path: '/api/gastos-proyecto/:id', acceso: OPERADORES,
    entrada: { params: IdParams, body: GastoEntrada }, salida: GastoSalida,
    handler: ({ params, body }, ctx) => aSalidaGasto(casos.gastos.actualizar(params.id, aComandoGasto(body), ctx.auditoria)),
  });

  ruta({
    metodo: 'DELETE', path: '/api/gastos-proyecto/:id', acceso: OPERADORES,
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.gastos.anular(params.id, ctx.auditoria),
  });
};
