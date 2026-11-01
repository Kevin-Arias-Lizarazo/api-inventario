// @ts-check
// HTTP schemas for /api/empleados. The frontend sends the whole object on PUT (id, codigo,
// contratado included): accepted and ignored. Business rules live in dominio.js / casos-de-uso.js.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

export const EmpleadoEntrada = z.strictObject({
  id: z.unknown().optional(),
  codigo: z.unknown().optional(),
  contratado: z.unknown().optional(),
  nombre: texto(200),
  documento: texto(50),
  cargo: texto(100),
  telefono: texto(50),
  correo: texto(200),
  direccion: texto(300),
  fechaIngreso: texto(30),
  hojaVida: texto(50_000),
  fotoUrl: texto(500),
});

/**
 * GET /api/empleados?q=&contratados= (Spring ignores unknown params, so this is not strict).
 * `contratados` accepts the values Spring converts to Boolean; blank means not set.
 */
export const EmpleadosListarQuery = z.object({
  q: z.string().max(200).optional(),
  contratados: z.string().max(10).regex(/^\s*(true|false|on|off|yes|no|1|0)?\s*$/i).optional(),
});

/** @param {string | undefined} v Spring Boolean conversion, then Boolean.TRUE.equals(...) */
export const esVerdadero = (v) => v != null && ['true', 'on', 'yes', '1'].includes(v.trim().toLowerCase());

export const EmpleadoSalida = z.object({
  id: z.number().int(),
  codigo: z.string().nullable(),
  nombre: z.string().nullable(),
  documento: z.string().nullable(),
  cargo: z.string().nullable(),
  telefono: z.string().nullable(),
  correo: z.string().nullable(),
  direccion: z.string().nullable(),
  fechaIngreso: z.string().nullable(),
  hojaVida: z.string().nullable(),
  fotoUrl: z.string().nullable(),
  contratado: z.boolean().nullable(),
});

export const EmpleadosPagina = PaginaSalida(EmpleadoSalida);

// ---- GET /api/empleados/{id}/equipamiento (Java domain objects serialized by Jackson) ----

const EppSalida = z.object({
  id: z.number().int(),
  nombre: z.string().nullable(),
  marca: z.string().nullable(),
  descripcion: z.string().nullable(),
  stock: z.number().nullable(),
  ultimoCosto: z.number().nullable(),
  fotoUrl: z.string().nullable(),
  stockMinimo: z.number().nullable(),
  fechaVencimiento: z.string().nullable(),
});

const HerramientaSalida = z.object({
  id: z.number().int(),
  nombre: z.string().nullable(),
  marca: z.string().nullable(),
  codigo: z.string().nullable(),
  descripcion: z.string().nullable(),
  fotoUrl: z.string().nullable(),
  cantidadTotal: z.number().nullable(),
  cantidadDanada: z.number().nullable(),
  cantidadPerdida: z.number().nullable(),
  cantidadAsignada: z.number().nullable(),
  cantidadDisponible: z.number().nullable(),
  ultimoCosto: z.number().nullable(),
  stockMinimo: z.number().nullable(),
});

const EntregaEppSalida = z.object({
  id: z.number().int(),
  fecha: z.string().nullable(),
  observacion: z.string().nullable(),
  fotoUrl: z.string().nullable(),
  firmaUrl: z.string().nullable(),
  empleado: EmpleadoSalida.nullable(),
  epp: EppSalida.nullable(),
  fechaVencimiento: z.string().nullable(),
});

const EntregaRopaSalida = z.object({
  id: z.number().int(),
  fecha: z.string().nullable(),
  fotoUrl: z.string().nullable(),
  firmaUrl: z.string().nullable(),
  observacion: z.string().nullable(),
  empleado: EmpleadoSalida.nullable(),
});

const AsignacionHerramientaSalida = z.object({
  id: z.number().int(),
  lugar: z.string().nullable(),
  fecha: z.string().nullable(),
  devuelta: z.boolean().nullable(),
  fechaDevolucion: z.string().nullable(),
  empleado: EmpleadoSalida.nullable(),
  herramienta: HerramientaSalida.nullable(),
  cantidad: z.number().nullable(),
});

export const EquipamientoSalida = z.object({
  empleado: EmpleadoSalida,
  entregasEpp: z.array(EntregaEppSalida),
  entregasRopa: z.array(EntregaRopaSalida),
  asignacionesHerramientas: z.array(AsignacionHerramientaSalida),
});

/**
 * @param {z.infer<typeof EmpleadoEntrada>} dto
 * @returns {import('./dominio.js').ComandoEmpleado}
 */
export const aComando = (dto) => ({
  nombre: dto.nombre,
  documento: dto.documento,
  cargo: dto.cargo,
  telefono: dto.telefono,
  correo: dto.correo,
  direccion: dto.direccion,
  fechaIngreso: dto.fechaIngreso,
  hojaVida: dto.hojaVida,
  fotoUrl: dto.fotoUrl,
});
