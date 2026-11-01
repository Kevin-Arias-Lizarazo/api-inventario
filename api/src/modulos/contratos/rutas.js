// @ts-check
// /api/contratos (+ prestaciones) and /api/simulador-costo — any authenticated user (Java:
// anyRequest().authenticated()); LECTOR read-only except POST /api/simulador-costo/calcular.
// DELETE voids (C4) and still answers 204.
import { z } from 'zod';
import { IdParams, ConsultaQuery, SinCuerpo } from '#plataforma/http/ruta.js';
import { consultaDesdeParams } from '#nucleo/paginacion.js';
import {
  ContratoEntrada, ExtraEntrada, SolicitudSimulacionEntrada, ExtraParams,
  ContratoSalida, ContratosPagina, ExtraSalida, PrestacionesContratoSalida, ResultadoSimulacionSalida,
  aComandoContrato, aComandoExtra, aSolicitudSimulacion,
} from './esquemas.js';

/**
 * @param {import('#plataforma/http/ruta.js').Ruta} ruta
 * @param {import('./casos-de-uso.js').CasosContratos} casos
 */
export const registrarRutasContratos = (ruta, casos) => {
  ruta({
    metodo: 'GET', path: '/api/contratos', acceso: 'autenticado',
    entrada: {}, salida: z.array(ContratoSalida),
    handler: () => casos.listar(),
  });
  ruta({
    metodo: 'GET', path: '/api/contratos/paginado', acceso: 'autenticado',
    entrada: { query: ConsultaQuery }, salida: ContratosPagina,
    handler: ({ query }) => casos.paginar(consultaDesdeParams(query)),
  });
  ruta({
    metodo: 'GET', path: '/api/contratos/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: ContratoSalida,
    handler: ({ params }) => casos.obtener(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/contratos', acceso: 'autenticado', estado: 201,
    entrada: { body: ContratoEntrada }, salida: ContratoSalida,
    handler: ({ body }, ctx) => casos.crear(aComandoContrato(body), ctx.auditoria),
  });
  ruta({
    metodo: 'PUT', path: '/api/contratos/:id', acceso: 'autenticado',
    entrada: { params: IdParams, body: ContratoEntrada }, salida: ContratoSalida,
    handler: ({ params, body }, ctx) => casos.actualizar(params.id, aComandoContrato(body), ctx.auditoria),
  });
  ruta({
    metodo: 'POST', path: '/api/contratos/:id/concluir', acceso: 'autenticado',
    entrada: { params: IdParams, body: SinCuerpo }, salida: ContratoSalida,
    handler: ({ params }, ctx) => casos.concluir(params.id, ctx.auditoria),
  });
  ruta({
    metodo: 'POST', path: '/api/contratos/:id/calcular-prestaciones', acceso: 'autenticado',
    entrada: { params: IdParams, body: SinCuerpo }, salida: PrestacionesContratoSalida,
    handler: ({ params }, ctx) => casos.calcularPrestaciones(params.id, ctx.auditoria),
  });
  ruta({
    metodo: 'GET', path: '/api/contratos/:id/prestaciones', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: PrestacionesContratoSalida,
    handler: ({ params }) => casos.listarPrestaciones(params.id),
  });
  ruta({
    metodo: 'POST', path: '/api/contratos/:id/prestaciones', acceso: 'autenticado', estado: 201,
    entrada: { params: IdParams, body: ExtraEntrada }, salida: ExtraSalida,
    handler: ({ params, body }, ctx) => casos.agregarExtra(params.id, aComandoExtra(body), ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/contratos/:id/prestaciones/:extraId', acceso: 'autenticado',
    entrada: { params: ExtraParams }, salida: null,
    handler: ({ params }, ctx) => casos.anularExtra(params.id, params.extraId, ctx.auditoria),
  });
  ruta({
    metodo: 'DELETE', path: '/api/contratos/:id', acceso: 'autenticado',
    entrada: { params: IdParams }, salida: null,
    handler: ({ params }, ctx) => casos.anular(params.id, ctx.auditoria),
  });

  // Pure calculation: 200, nothing persisted (Java SimuladorCostoControlador).
  ruta({
    metodo: 'POST', path: '/api/simulador-costo/calcular', acceso: 'autenticado', permiteLector: true,
    entrada: { body: SolicitudSimulacionEntrada.nullable().optional() }, salida: ResultadoSimulacionSalida,
    handler: ({ body }) => casos.simulador.calcular(aSolicitudSimulacion(body ?? null)),
  });
};
