// @ts-check
// HTTP schemas for /api/proyectos. The frontend may send the whole object (id, codigo): accepted and ignored.
// Business rules (and their Spanish messages) live in dominio.js / casos-de-uso.js.
import { z } from 'zod';
import { PaginaSalida } from '#plataforma/http/ruta.js';

const texto = (max = 255) => z.string().max(max).nullable().optional();

export const ProyectoEntrada = z.strictObject({
  id: z.unknown().optional(),
  codigo: z.unknown().optional(),
  nombre: texto(200),
  cliente: texto(200),
  ubicacion: texto(300),
  descripcion: texto(5000),
  fechaInicio: texto(30),
  fechaFin: texto(30),
  estado: texto(30),
});

/** GET /api/proyectos?estado=... (Spring ignores unknown params, so this is not strict). */
export const ProyectosListarQuery = z.object({
  estado: z.string().max(30).optional(),
});

export const ProyectoSalida = z.object({
  id: z.number().int(),
  codigo: z.string().nullable(),
  nombre: z.string().nullable(),
  cliente: z.string().nullable(),
  ubicacion: z.string().nullable(),
  descripcion: z.string().nullable(),
  fechaInicio: z.string().nullable(),
  fechaFin: z.string().nullable(),
  estado: z.string().nullable(),
});

export const ProyectosPagina = PaginaSalida(ProyectoSalida);

/**
 * @param {z.infer<typeof ProyectoEntrada>} dto
 * @returns {import('./dominio.js').ComandoProyecto}
 */
export const aComando = (dto) => ({
  nombre: dto.nombre,
  cliente: dto.cliente,
  ubicacion: dto.ubicacion,
  descripcion: dto.descripcion,
  fechaInicio: dto.fechaInicio,
  fechaFin: dto.fechaFin,
  estado: dto.estado,
});
